import { randomUUID } from 'crypto';
import { formatUserDisplayName } from '@attraccess/shared';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { RbacService } from '../../../../users-and-auth/rbac/rbac.service';
import { CardOperationsService } from '../../card-operations.service';
import { AttractapEvent, AttractapEventType, AuthenticatedWebSocket, CardDetection } from '../../websocket.types';
import { ResourceActionGuard } from '../resource-action.guard';
import { CardSessionService } from '../ui/card-session.service';
import { type IntroductionTarget, ReaderIntroductionsService } from './reader-introductions.service';

/** A checked card may wait this long for the confirmation. The reader signs the introducer out long before. */
export const GRANT_TTL_MS = 5 * 60_000;

type GrantResult = { success: true; alreadyIntroduced: boolean } | { error: string };

/** The person a card named, waiting for the introducer's confirmation. Lives on the connection only. */
export interface PendingIntroductionGrant {
  id: string;
  introducerUserId: number;
  resourceId: number;
  trainee: { userId: number; cardUid: string };
  expiresAt: number;
  /** One result per target: the same confirmation sent again gets the same answer and grants nothing twice. */
  results: Map<string, Promise<GrantResult>>;
}

/**
 * "Grant an introduction" on a reader: the introducer stays signed in, the other person taps their card, the
 * introducer confirms. The reader only ever names a grant the server opened for a card it checked, never a person.
 */
@Injectable()
export class AttractapIntroductionGrantHandler {
  private readonly logger = new Logger(AttractapIntroductionGrantHandler.name);

  @Inject(ResourceActionGuard)
  private resourceActionGuard: ResourceActionGuard;

  @Inject(CardOperationsService)
  private cardOperations: CardOperationsService;

  @Inject(CardSessionService)
  private cardSessions: CardSessionService;

  @Inject(ReaderIntroductionsService)
  private introductions: ReaderIntroductionsService;

  @Inject(RbacService)
  private rbacService: RbacService;

  /** The other person's card. Who is signed in does not change. */
  public async handleCardDetected(
    socket: AuthenticatedWebSocket,
    detection: CardDetection,
    resourceId: number,
    cardSessionId: unknown,
  ) {
    const introducerUserId = socket.state.verifiedUserId;
    const type = AttractapEventType.INTRODUCTION_GRANT_CARD;
    const reply = (result: Record<string, unknown>) =>
      socket.sendMessage(new AttractapEvent(type, { ...result, resourceId, detectionId: detection.detectionId }));
    socket.state.introductionGrant = null;
    this.cardSessions.resume(socket, cardSessionId, introducerUserId);
    const echo = { resourceId, detectionId: detection.detectionId };
    if (
      !(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, undefined, undefined, echo))
    ) {
      return;
    }

    try {
      if (!(await this.mayIntroduce(introducerUserId, { resourceId }))) {
        await reply({ error: 'NOT_AUTHORIZED' });
        return;
      }
      const verified = await this.cardOperations.verifyCard(socket, 'introduction-grant', detection);
      if (!verified.ok) {
        await reply({ error: verified.error });
        return;
      }
      // Signed out while the card was checked: nobody is left who could confirm.
      if (socket.state.verifiedUserId !== introducerUserId) return;
      const owner = verified.card.user;
      if (!owner) {
        await reply({ error: 'CARD_NOT_FOUND' });
        return;
      }
      if (owner.id === introducerUserId) {
        await reply({ error: 'OWN_CARD' });
        return;
      }
      const grant: PendingIntroductionGrant = {
        id: randomUUID(),
        introducerUserId,
        resourceId,
        trainee: { userId: owner.id, cardUid: detection.uid },
        expiresAt: Date.now() + GRANT_TTL_MS,
        results: new Map(),
      };
      socket.state.introductionGrant = grant;
      await reply({ grantId: grant.id, displayName: formatUserDisplayName(owner) });
    } catch (error) {
      this.logger.error(`Failed to check the card for an introduction: ${(error as Error).message}`);
      await reply({ error: 'REQUEST_FAILED' });
    }
  }

  public async handleConfirm(socket: AuthenticatedWebSocket, data: AttractapEvent['data']) {
    const userId = socket.state.verifiedUserId;
    const { resourceId, groupId, grantId, requestId, cardSessionId } = (data.payload ?? {}) as {
      resourceId: number;
      groupId?: unknown;
      grantId?: unknown;
      requestId?: number;
      cardSessionId?: unknown;
    };
    const type = AttractapEventType.CONFIRM_INTRODUCTION_GRANT;
    this.cardSessions.resume(socket, cardSessionId, userId);
    if (!(await this.resourceActionGuard.validateResourceAction(socket, resourceId, type, requestId))) return;

    const grant = socket.state.introductionGrant;
    let result: GrantResult;
    if (
      !grant ||
      grant.id !== grantId ||
      grant.introducerUserId !== userId ||
      grant.resourceId !== resourceId ||
      grant.expiresAt <= Date.now()
    ) {
      result = { error: 'GRANT_EXPIRED' };
    } else if (groupId !== undefined && !Number.isInteger(groupId)) {
      result = { error: 'INVALID_PARAMS' };
    } else {
      result = await this.confirmOnce(grant, { resourceId, groupId: groupId as number | undefined });
    }
    await socket.sendMessage(
      new AttractapEvent(type, {
        ...result,
        resourceId,
        ...(Number.isSafeInteger(requestId) && requestId > 0 ? { requestId } : {}),
      }),
    );
  }

  private async confirmOnce(grant: PendingIntroductionGrant, target: IntroductionTarget): Promise<GrantResult> {
    const key = String(target.groupId ?? 'resource');
    let running = grant.results.get(key);
    if (!running) {
      running = this.confirm(grant, target).catch((error: Error): GrantResult => {
        this.logger.error(`Failed to grant an introduction: ${error.message}`);
        return { error: 'REQUEST_FAILED' };
      });
      grant.results.set(key, running);
    }
    const result = await running;
    // Only what was saved is remembered; a refusal or failure is checked anew.
    if ('error' in result && grant.results.get(key) === running) grant.results.delete(key);
    return result;
  }

  /** Right, target and card are checked again: any of them may have changed since the tap. */
  private async confirm(
    { introducerUserId, trainee }: PendingIntroductionGrant,
    target: IntroductionTarget,
  ): Promise<GrantResult> {
    if (
      target.groupId !== undefined &&
      !(await this.introductions.isGroupOfResource(target.groupId, target.resourceId))
    )
      return { error: 'NOT_AUTHORIZED' };
    if (!(await this.mayIntroduce(introducerUserId, target))) return { error: 'NOT_AUTHORIZED' };
    const card = await this.cardOperations.recheckCard(trainee.cardUid, trainee.userId);
    if (!card.ok) return { error: card.error ?? 'CARD_NOT_FOUND' };
    if (await this.introductions.isIntroduced(trainee.userId, target))
      return { success: true, alreadyIntroduced: true };
    await this.introductions.grant(introducerUserId, trainee.userId, target);
    return { success: true, alreadyIntroduced: false };
  }

  private async mayIntroduce(userId: number, target: IntroductionTarget): Promise<boolean> {
    const effectivePermissions = await this.rbacService.getEffectivePermissions(userId);
    return this.introductions.mayIntroduce({ id: userId, effectivePermissions }, target);
  }
}
