import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import type { AttractapNfcCard } from '@attraccess/application-models';
import {
  IDENTITY_CHECK_VALIDITY_MS,
  IDENTITY_CHECK_WINDOW_MS,
} from '../../users-and-auth/auth/two-factor-recovery/recovery-constants';
import type { IdentityCheckRecord } from '../../users-and-auth/auth/two-factor-recovery/two-factor-recovery-store.port';
import { screenOwner } from '../websockets/reader-screen.service';
import { IdentityCheckService } from './identity-check.service';

const check = (extra: Partial<IdentityCheckRecord> = {}): IdentityCheckRecord => ({
  id: 'check-1',
  adminId: 1,
  userId: 2,
  readerId: 5,
  status: 'armed',
  armedAt: new Date(),
  armedUntil: new Date(Date.now() + 60_000),
  passedAt: null,
  cardId: null,
  ...extra,
});

const card = (extra: Record<string, unknown> = {}) =>
  ({ id: 77, type: 'aes', isActive: true, user: { id: 2 }, ...extra }) as unknown as AttractapNfcCard;

describe('IdentityCheckService', () => {
  const store = {
    createIdentityCheck: jest.fn().mockResolvedValue(undefined),
    findIdentityCheck: jest.fn(),
    findArmedChecksAtReader: jest.fn(),
    markIdentityCheckPassed: jest.fn(),
    cancelIdentityCheck: jest.fn().mockResolvedValue(undefined),
  };
  const attractap = { findReaderById: jest.fn(), getNFCCardsByUserId: jest.fn() };
  const router = { holders: jest.fn() };
  const screen = { claim: jest.fn(), release: jest.fn() };
  const service = new IdentityCheckService(store as never, attractap as never, router as never, screen as never);
  const request = { readerId: 5, userId: 2, adminId: 1 };

  beforeEach(() => {
    jest.clearAllMocks();
    attractap.findReaderById.mockResolvedValue({ id: 5, pairingState: 'paired' });
    attractap.getNFCCardsByUserId.mockResolvedValue([card()]);
    router.holders.mockResolvedValue(['instance-a']);
    store.findArmedChecksAtReader.mockResolvedValue([]);
    screen.claim.mockResolvedValue(true);
  });

  describe('start', () => {
    it('arms the reader for 120 seconds and claims its screen under the id of the check', async () => {
      const armed = await service.start(request, false);

      expect(armed).toMatchObject({
        adminId: 1,
        userId: 2,
        readerId: 5,
        status: 'armed',
        passedAt: null,
        cardId: null,
      });
      expect(armed.armedUntil.getTime() - armed.armedAt.getTime()).toBe(IDENTITY_CHECK_WINDOW_MS);
      expect(store.createIdentityCheck).toHaveBeenCalledWith(armed);
      expect(screen.claim).toHaveBeenCalledWith(5, screenOwner('identity-check', armed.id), IDENTITY_CHECK_WINDOW_MS);
    });

    it('refuses an unknown or unpaired reader and an offline one', async () => {
      attractap.findReaderById.mockResolvedValueOnce(null);
      await expect(service.start(request, false)).rejects.toThrow(NotFoundException);
      attractap.findReaderById.mockResolvedValueOnce({ id: 5, pairingState: 'revoked' });
      await expect(service.start(request, false)).rejects.toThrow(BadRequestException);
      router.holders.mockResolvedValueOnce([]);
      await expect(service.start(request, false)).rejects.toThrow(new NotFoundException('READER_OFFLINE'));
      expect(store.createIdentityCheck).not.toHaveBeenCalled();
    });

    it.each([
      ['no card at all', []],
      ['only a UID-only card, which can be cloned', [card({ type: 'uid-only' })]],
      ['only an inactive card', [card({ isActive: false })]],
    ])('refuses a user with %s', async (_name, cards) => {
      attractap.getNFCCardsByUserId.mockResolvedValue(cards);

      await expect(service.start(request, false)).rejects.toThrow(
        new BadRequestException('TwoFactorIdentityCheckNoAesCard'),
      );
      expect(store.createIdentityCheck).not.toHaveBeenCalled();
    });

    it('refuses a reader a card flow of this instance keeps busy', async () => {
      await expect(service.start(request, true)).rejects.toThrow(new ConflictException('READER_BUSY'));
      expect(store.createIdentityCheck).not.toHaveBeenCalled();
    });

    it('refuses a reader another check is waiting at, even on another instance', async () => {
      store.findArmedChecksAtReader.mockResolvedValue([check({ id: 'other' })]);

      await expect(service.start(request, false)).rejects.toThrow(new ConflictException('READER_BUSY'));
      expect(store.createIdentityCheck).not.toHaveBeenCalled();
    });

    it('withdraws the check when the screen is taken meanwhile', async () => {
      screen.claim.mockResolvedValue(false);
      store.findIdentityCheck.mockImplementation(async (id: string) => check({ id }));

      await expect(service.start(request, false)).rejects.toThrow(new ConflictException('READER_BUSY'));

      expect(store.cancelIdentityCheck).toHaveBeenCalledTimes(1);
    });
  });

  describe('recordVerifiedTap', () => {
    beforeEach(() => {
      store.findArmedChecksAtReader.mockResolvedValue([check()]);
      store.markIdentityCheckPassed.mockResolvedValue(true);
    });

    it('passes the check for the card of the user, records the card and releases the screen', async () => {
      const passed = await service.recordVerifiedTap(5, card());

      expect(passed).toEqual(['check-1']);
      expect(store.markIdentityCheckPassed).toHaveBeenCalledWith('check-1', 77, expect.any(Date), expect.any(Date));
      expect(screen.release).toHaveBeenCalledWith(5, screenOwner('identity-check', 'check-1'));
    });

    it('does not pass the check for the card of another user', async () => {
      expect(await service.recordVerifiedTap(5, card({ user: { id: 3 } }))).toEqual([]);
      expect(store.markIdentityCheckPassed).not.toHaveBeenCalled();
      expect(screen.release).not.toHaveBeenCalled();
    });

    it.each([
      ['a UID-only card', { type: 'uid-only' }],
      ['an inactive card', { isActive: false }],
      ['a card without a user', { user: null }],
    ])('does not pass the check for %s', async (_name, extra) => {
      expect(await service.recordVerifiedTap(5, card(extra))).toEqual([]);
      expect(store.findArmedChecksAtReader).not.toHaveBeenCalled();
      expect(store.markIdentityCheckPassed).not.toHaveBeenCalled();
    });

    it('ignores a tap that does not come from a reader', async () => {
      expect(await service.recordVerifiedTap(null, card())).toEqual([]);
      expect(store.findArmedChecksAtReader).not.toHaveBeenCalled();
    });

    it('passes a check once: a check that expired or was passed meanwhile stays as it is', async () => {
      store.markIdentityCheckPassed.mockResolvedValue(false);

      expect(await service.recordVerifiedTap(5, card())).toEqual([]);
      expect(screen.release).not.toHaveBeenCalled();
    });

    it('never fails the tap when the store does', async () => {
      store.findArmedChecksAtReader.mockRejectedValue(new Error('database down'));

      await expect(service.recordVerifiedTap(5, card())).resolves.toEqual([]);
    });
  });

  describe('status', () => {
    it('shows the administrator their own check as armed, then passed', async () => {
      store.findIdentityCheck.mockResolvedValue(check());
      expect(await service.status('check-1', 1)).toMatchObject({ state: 'armed', readerId: 5 });

      const passedAt = new Date();
      store.findIdentityCheck.mockResolvedValue(check({ status: 'passed', passedAt, cardId: 77 }));
      expect(await service.status('check-1', 1)).toMatchObject({ state: 'passed', passedAt });
    });

    it('reports an armed check after its window and a passed check after 10 minutes as expired', async () => {
      store.findIdentityCheck.mockResolvedValue(check({ armedUntil: new Date(Date.now() - 1) }));
      expect((await service.status('check-1', 1)).state).toBe('expired');

      store.findIdentityCheck.mockResolvedValue(
        check({ status: 'passed', passedAt: new Date(Date.now() - IDENTITY_CHECK_VALIDITY_MS - 1000) }),
      );
      expect((await service.status('check-1', 1)).state).toBe('expired');
    });

    it('reports a spent check as used', async () => {
      store.findIdentityCheck.mockResolvedValue(check({ status: 'used', passedAt: new Date() }));

      expect((await service.status('check-1', 1)).state).toBe('used');
    });

    it("answers 404 for another administrator's check and for an unknown one, so ids cannot be probed", async () => {
      store.findIdentityCheck.mockResolvedValueOnce(check({ adminId: 9 })).mockResolvedValueOnce(null);

      await expect(service.status('check-1', 1)).rejects.toThrow(NotFoundException);
      await expect(service.status('nope', 1)).rejects.toThrow(NotFoundException);
    });
  });

  describe('cancel', () => {
    it('stops the check and frees the screen', async () => {
      store.findIdentityCheck.mockResolvedValue(check());

      await service.cancel('check-1', 1);

      expect(store.cancelIdentityCheck).toHaveBeenCalledWith('check-1');
      expect(screen.release).toHaveBeenCalledWith(5, screenOwner('identity-check', 'check-1'));
    });

    it("answers 404 for another administrator's check, like status", async () => {
      store.findIdentityCheck.mockResolvedValue(check({ adminId: 9 }));

      await expect(service.cancel('check-1', 1)).rejects.toThrow(NotFoundException);
      expect(store.cancelIdentityCheck).not.toHaveBeenCalled();
    });

    it('answers 404 when the check belongs to another user than the one in the path', async () => {
      store.findIdentityCheck.mockResolvedValue(check());

      await expect(service.cancel('check-1', 1, 999)).rejects.toThrow(NotFoundException);
      await expect(service.status('check-1', 1, 999)).rejects.toThrow(NotFoundException);
      expect(store.cancelIdentityCheck).not.toHaveBeenCalled();
    });
  });

  describe('hasArmed', () => {
    it('tells whether a check waits at the reader', async () => {
      expect(await service.hasArmed(5)).toBe(false);
      store.findArmedChecksAtReader.mockResolvedValue([check()]);
      expect(await service.hasArmed(5)).toBe(true);
    });
  });
});
