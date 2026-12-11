import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { AttractapNfcCard } from '@attraccess/application-models';
import {
  IDENTITY_CHECK_VALIDITY_MS,
  IDENTITY_CHECK_WINDOW_MS,
} from '../../users-and-auth/auth/two-factor-recovery/recovery-constants';
import {
  TWO_FACTOR_RECOVERY_STORE,
  type IdentityCheckRecord,
  type TwoFactorRecoveryStore,
} from '../../users-and-auth/auth/two-factor-recovery/two-factor-recovery-store.port';
import { rethrowValkeyUnavailable } from '../../cluster/valkey-call';
import { AttractapService } from '../attractap.service';
import { assertReaderPaired } from '../reader-pairing';
import { ReaderRouter } from '../websockets/reader-router';
import { ReaderScreenService, screenOwner } from '../websockets/reader-screen.service';
import { CARD_WRITE_START_ERRORS } from '../websockets/handlers/card/card-write-errors';

export type IdentityCheckState = 'armed' | 'passed' | 'expired' | 'used';

export interface IdentityCheckView {
  id: string;
  readerId: number;
  state: IdentityCheckState;
  armedUntil: Date;
  passedAt: Date | null;
}

/**
 * Card tap as a way to check a person's identity before an administrator recovers their two-factor sign-in
 * (ATT-1471). The state lives in the database, so any API instance sees it: the instance that holds the reader
 * records the pass, and the instance that serves the administrator's request reads and spends it. Only a card the
 * server authenticated with its stored key counts; a UID alone proves nothing, as UIDs can be cloned.
 */
@Injectable()
export class IdentityCheckService {
  private readonly logger = new Logger(IdentityCheckService.name);

  constructor(
    @Inject(TWO_FACTOR_RECOVERY_STORE) private readonly store: TwoFactorRecoveryStore,
    private readonly attractapService: AttractapService,
    private readonly router: ReaderRouter,
    private readonly screen: ReaderScreenService,
  ) {}

  /**
   * Arms a reader to watch for the card of `userId` for 120 seconds. The tap itself is an ordinary login tap, so
   * the reader firmware does not change. `readerBusy` tells whether a card flow of this instance keeps the reader.
   */
  async start(data: { readerId: number; userId: number; adminId: number }, readerBusy: boolean) {
    const reader = await this.attractapService.findReaderById(data.readerId);
    if (!reader) throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_NOT_FOUND);
    assertReaderPaired(reader);
    if (!(await this.userHasAesCard(data.userId))) throw new BadRequestException('TwoFactorIdentityCheckNoAesCard');
    const holders = await this.router.holders(data.readerId).catch(rethrowValkeyUnavailable);
    if (holders.length === 0) throw new NotFoundException(CARD_WRITE_START_ERRORS.READER_OFFLINE);
    if (readerBusy || (await this.hasArmed(data.readerId))) {
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }
    // The claim is keyed by the check id, so any instance can release it when the card was tapped.
    const check = await this.create(data.adminId, data.userId, data.readerId);
    if (!(await this.screen.claim(data.readerId, screenOwner('identity-check', check.id), IDENTITY_CHECK_WINDOW_MS))) {
      await this.cancel(check.id, data.adminId);
      throw new ConflictException(CARD_WRITE_START_ERRORS.READER_BUSY);
    }
    return check;
  }

  /** Whether the user has an active card that is authenticated with a key. UID-only cards do not count. */
  async userHasAesCard(userId: number): Promise<boolean> {
    return (await this.attractapService.getNFCCardsByUserId(userId)).some(
      (card) => card.isActive && card.type === 'aes',
    );
  }

  async create(adminId: number, userId: number, readerId: number): Promise<IdentityCheckRecord> {
    const now = new Date();
    const check: IdentityCheckRecord = {
      id: randomUUID(),
      adminId,
      userId,
      readerId,
      status: 'armed',
      armedAt: now,
      armedUntil: new Date(now.getTime() + IDENTITY_CHECK_WINDOW_MS),
      passedAt: null,
      cardId: null,
    };
    await this.store.createIdentityCheck(check);
    return check;
  }

  /** Whether an identity check is waiting for a card at the reader. */
  async hasArmed(readerId: number): Promise<boolean> {
    return (await this.store.findArmedChecksAtReader(readerId, new Date())).length > 0;
  }

  /**
   * A card was authenticated at a reader (a normal login tap). Passes the checks waiting there for this card's
   * owner and returns their ids. A failure here never fails the tap.
   */
  async recordVerifiedTap(readerId: number | null, card: AttractapNfcCard): Promise<string[]> {
    if (readerId == null || card.type !== 'aes' || !card.isActive || !card.user) return [];
    try {
      const now = new Date();
      const passed: string[] = [];
      for (const check of await this.store.findArmedChecksAtReader(readerId, now)) {
        if (check.userId !== card.user.id) continue;
        if (await this.store.markIdentityCheckPassed(check.id, card.id, now, now)) {
          passed.push(check.id);
          this.screen.release(readerId, screenOwner('identity-check', check.id));
        }
      }
      return passed;
    } catch (error) {
      this.logger.error(`Could not record an identity check at reader ${readerId}: ${(error as Error).message}`);
      return [];
    }
  }

  /**
   * The administrator's own view of a check, as asked for under the user it belongs to. Everything else gets 404, so
   * ids cannot be probed.
   */
  async status(id: string, adminId: number, userId?: number): Promise<IdentityCheckView> {
    const check = await this.store.findIdentityCheck(id);
    if (!check || check.adminId !== adminId || (userId !== undefined && check.userId !== userId)) {
      throw new NotFoundException('IdentityCheckNotFound');
    }
    const now = Date.now();
    let state: IdentityCheckState = check.status;
    if (check.status === 'armed' && check.armedUntil.getTime() <= now) state = 'expired';
    if (check.status === 'passed' && (check.passedAt?.getTime() ?? 0) + IDENTITY_CHECK_VALIDITY_MS <= now) {
      state = 'expired';
    }
    return { id: check.id, readerId: check.readerId, state, armedUntil: check.armedUntil, passedAt: check.passedAt };
  }

  async cancel(id: string, adminId: number, userId?: number): Promise<IdentityCheckRecord> {
    const check = await this.store.findIdentityCheck(id);
    if (!check || check.adminId !== adminId || (userId !== undefined && check.userId !== userId)) {
      throw new NotFoundException('IdentityCheckNotFound');
    }
    await this.store.cancelIdentityCheck(id);
    this.screen.release(check.readerId, screenOwner('identity-check', check.id));
    return check;
  }
}
