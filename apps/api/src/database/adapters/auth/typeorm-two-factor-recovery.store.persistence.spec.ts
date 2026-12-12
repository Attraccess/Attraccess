import type { DataSource } from 'typeorm';
import {
  TwoFactorAdminCode,
  TwoFactorIdentityCheck,
  TwoFactorRecoveryCode,
  TwoFactorRecoveryRequest,
  TwoFactorUserState,
  User,
} from '@attraccess/database-entities';
import { PostgresDatabaseFixture } from '../postgres-database.test-fixture';
import { TypeOrmTwoFactorRecoveryStore } from './typeorm-two-factor-recovery.store';
import type { IdentityCheckRecord } from '../../../users-and-auth/auth/two-factor-recovery/two-factor-recovery-store.port';

jest.setTimeout(60_000);

const storeOn = (source: DataSource) =>
  new TypeOrmTwoFactorRecoveryStore(
    source,
    source.getRepository(TwoFactorRecoveryCode),
    source.getRepository(TwoFactorAdminCode),
    source.getRepository(TwoFactorRecoveryRequest),
    source.getRepository(TwoFactorUserState),
    source.getRepository(TwoFactorIdentityCheck),
  );

const minutes = (count: number) => new Date(Date.now() + count * 60_000);
const CHECK_ID = '8b3f1c2e-0000-4000-8000-000000000001';
const newCheck = (extra: Partial<IdentityCheckRecord> = {}): IdentityCheckRecord => ({
  id: CHECK_ID,
  adminId: 1,
  userId: 2,
  readerId: 5,
  status: 'armed',
  armedAt: new Date(),
  armedUntil: minutes(2),
  passedAt: null,
  cardId: null,
  ...extra,
});

describe('TypeOrmTwoFactorRecoveryStore on a real PostgreSQL database', () => {
  let fixture: PostgresDatabaseFixture;
  let first: DataSource;
  let second: DataSource;
  let store: TypeOrmTwoFactorRecoveryStore;
  let other: TypeOrmTwoFactorRecoveryStore;

  beforeAll(async () => {
    fixture = await PostgresDatabaseFixture.create();
    first = await fixture.open();
    second = await fixture.open();
    await first.getRepository(User).save([
      { id: 1, username: 'admin', email: 'admin@example.com' },
      { id: 2, username: 'sam', email: 'sam@example.com' },
      { id: 3, username: 'second', email: 'second@example.com' },
    ]);
    store = storeOn(first);
    other = storeOn(second);
  });
  afterAll(() => fixture.close());

  beforeEach(async () => {
    for (const entity of [
      TwoFactorRecoveryCode,
      TwoFactorAdminCode,
      TwoFactorRecoveryRequest,
      TwoFactorUserState,
      TwoFactorIdentityCheck,
    ]) {
      await first.getRepository(entity).clear();
    }
  });

  describe('recovery codes', () => {
    it('replaces the codes of one user as a whole and leaves other users alone', async () => {
      await store.replaceRecoveryCodes(2, ['a', 'b', 'c']);
      await store.replaceRecoveryCodes(3, ['x']);
      await store.replaceRecoveryCodes(2, ['d', 'e']);

      expect(await store.countUnusedRecoveryCodes(2)).toBe(2);
      expect(await store.consumeRecoveryCode(2, 'a', new Date())).toBe(false);
      expect(await store.consumeRecoveryCode(2, 'd', new Date())).toBe(true);
      expect(await store.countUnusedRecoveryCodes(3)).toBe(1);
    });

    it('keeps the old codes when the new set cannot be stored', async () => {
      await store.replaceRecoveryCodes(2, ['a', 'b']);

      await expect(store.replaceRecoveryCodes(2, ['same', 'same'])).rejects.toThrow();

      expect(await store.countUnusedRecoveryCodes(2)).toBe(2);
    });

    it('spends a code once, even when two connections race for it', async () => {
      await store.replaceRecoveryCodes(2, ['a', 'b']);

      const results = await Promise.all(
        Array.from({ length: 8 }, (_, index) => (index % 2 ? store : other).consumeRecoveryCode(2, 'a', new Date())),
      );

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.countUnusedRecoveryCodes(2)).toBe(1);
    });

    it('does not spend the code of another user, and deletes all codes of a user', async () => {
      await store.replaceRecoveryCodes(2, ['a']);
      await store.replaceRecoveryCodes(3, ['b']);

      expect(await store.consumeRecoveryCode(3, 'a', new Date())).toBe(false);
      await store.deleteRecoveryCodes(2);

      expect(await store.countUnusedRecoveryCodes(2)).toBe(0);
      expect(await store.countUnusedRecoveryCodes(3)).toBe(1);
    });
  });

  describe('admin codes', () => {
    it('keeps only the newest code of a user, so an earlier one is replaced', async () => {
      await store.issueAdminCode(2, 'old', 1, new Date(), minutes(30));
      await store.issueAdminCode(2, 'new', 1, new Date(), minutes(30));

      expect(await store.consumeAdminCode(2, 'old', new Date())).toBe(false);
      expect(await store.consumeAdminCode(2, 'new', new Date())).toBe(true);
    });

    it('spends a code once across connections', async () => {
      await store.issueAdminCode(2, 'code', 1, new Date(), minutes(30));

      const results = await Promise.all([
        store.consumeAdminCode(2, 'code', new Date()),
        other.consumeAdminCode(2, 'code', new Date()),
        store.consumeAdminCode(2, 'code', new Date()),
        other.consumeAdminCode(2, 'code', new Date()),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.findActiveAdminCode(2, new Date())).toBeNull();
    });

    it('refuses an expired code, and the code of another user', async () => {
      await store.issueAdminCode(2, 'late', 1, minutes(-40), minutes(-10));
      await store.issueAdminCode(3, 'other', 1, new Date(), minutes(30));

      expect(await store.consumeAdminCode(2, 'late', new Date())).toBe(false);
      expect(await store.consumeAdminCode(2, 'other', new Date())).toBe(false);
      expect(await store.findActiveAdminCode(2, new Date())).toBeNull();
    });

    it('shows the active code without its hash, and a CLI code without an issuer', async () => {
      const expiresAt = minutes(30);
      await store.issueAdminCode(2, 'code', null, new Date(), expiresAt);

      const active = await store.findActiveAdminCode(2, new Date());

      expect(active).toEqual({ userId: 2, issuerId: null, issuedAt: expect.any(Date), expiresAt });
      expect(JSON.stringify(active)).not.toContain('code"');
    });

    it('limits the hash column to 64 characters', async () => {
      await store.issueAdminCode(2, 'x'.repeat(43), 1, new Date(), minutes(30));

      await expect(store.issueAdminCode(2, 'x'.repeat(65), 1, new Date(), minutes(30))).rejects.toThrow();
    });
  });

  describe('user state', () => {
    it('is empty for a user without bookkeeping', async () => {
      expect(await store.getUserState(2)).toEqual({
        passwordResetByEmailAt: null,
        passwordSetByAdminAt: null,
        adminCodeIssuedAt: null,
        recoveryPending: false,
      });
    });

    it('sets each timestamp and the pending flag independently and keeps the others', async () => {
      const at = new Date('2026-12-01T10:00:00Z');
      await store.markPasswordResetByEmail(2, at);
      await store.markAdminCodeIssued(2, new Date('2026-12-02T10:00:00Z'));
      await store.setRecoveryPending(2, true);
      await other.markPasswordSetByAdmin(2, new Date('2026-12-03T10:00:00Z'));

      expect(await store.getUserState(2)).toEqual({
        passwordResetByEmailAt: at,
        adminCodeIssuedAt: new Date('2026-12-02T10:00:00Z'),
        passwordSetByAdminAt: new Date('2026-12-03T10:00:00Z'),
        recoveryPending: true,
      });

      await store.setRecoveryPending(2, false);
      expect((await store.getUserState(2)).recoveryPending).toBe(false);
      expect((await store.getUserState(2)).passwordResetByEmailAt).toEqual(at);
    });

    it('overwrites an earlier timestamp and does not touch other users', async () => {
      await store.markPasswordResetByEmail(2, new Date('2026-12-01T10:00:00Z'));
      await store.markPasswordResetByEmail(2, new Date('2026-12-05T10:00:00Z'));

      expect((await store.getUserState(2)).passwordResetByEmailAt).toEqual(new Date('2026-12-05T10:00:00Z'));
      expect((await store.getUserState(3)).passwordResetByEmailAt).toBeNull();
    });
  });

  describe('requests', () => {
    const create = (userId = 2) =>
      store.createRequest({
        userId,
        requesterId: 1,
        method: 'card_tap',
        reason: 'Lost the phone',
        readerId: 5,
        cardId: 9,
        expiresAt: minutes(60),
      });
    const decision = (status: 'approved' | 'rejected' = 'approved') => ({
      status,
      deciderId: 3,
      note: 'Checked',
      decidedAt: new Date(),
      approvalExpiresAt: status === 'approved' ? minutes(60) : null,
    });

    it('creates a pending request and finds it as the open one', async () => {
      const request = await create();

      expect(request).toMatchObject({
        userId: 2,
        requesterId: 1,
        method: 'card_tap',
        reason: 'Lost the phone',
        readerId: 5,
        cardId: 9,
        status: 'pending',
        deciderId: null,
      });
      expect(await store.findOpenRequest(2)).toEqual(request);
      expect(await store.findRequest(request.id)).toEqual(request);
      expect(await store.findRequest(request.id + 1000)).toBeNull();
    });

    it('lets exactly one of two concurrent decisions win', async () => {
      const request = await create();

      const results = await Promise.all([
        store.decideRequest(request.id, decision('approved')),
        other.decideRequest(request.id, decision('rejected')),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect((await store.findRequest(request.id))?.status).toBe(results[0] ? 'approved' : 'rejected');
    });

    it('stores the approval, and issues an approved request once', async () => {
      const request = await create();
      await store.decideRequest(request.id, decision());

      expect(await store.findOpenRequest(2)).toMatchObject({
        status: 'approved',
        deciderId: 3,
        decisionNote: 'Checked',
        approvalExpiresAt: expect.any(Date),
      });
      const issued = await Promise.all([store.markRequestIssued(request.id), other.markRequestIssued(request.id)]);

      expect(issued.filter(Boolean)).toHaveLength(1);
      expect(await store.findOpenRequest(2)).toBeNull();
    });

    it('does not issue a pending or rejected request, nor decide an issued one', async () => {
      const pending = await create();
      expect(await store.markRequestIssued(pending.id)).toBe(false);
      await store.decideRequest(pending.id, decision('rejected'));
      expect(await store.markRequestIssued(pending.id)).toBe(false);
      expect(await store.decideRequest(pending.id, decision())).toBe(false);
      expect(await store.findOpenRequest(2)).toBeNull();
    });

    it('cancels the open requests of one user only, and finds the newest open one', async () => {
      const older = await create();
      const newer = await create();
      const foreign = await create(3);
      expect((await store.findOpenRequest(2))?.id).toBe(newer.id);

      await store.cancelOpenRequests(2);

      expect(await store.findOpenRequest(2)).toBeNull();
      expect((await store.findRequest(older.id))?.status).toBe('cancelled');
      expect((await store.findOpenRequest(3))?.id).toBe(foreign.id);
    });
  });

  describe('identity checks', () => {
    const passed = (extra: Partial<IdentityCheckRecord> = {}) =>
      newCheck({ status: 'passed', passedAt: new Date(), cardId: 9, ...extra });

    it('round-trips a check and lists the armed, unexpired ones at a reader', async () => {
      const check = newCheck();
      await store.createIdentityCheck(check);
      await store.createIdentityCheck(newCheck({ id: '8b3f1c2e-0000-4000-8000-000000000002', readerId: 6 }));
      await store.createIdentityCheck(
        newCheck({ id: '8b3f1c2e-0000-4000-8000-000000000003', armedUntil: minutes(-1) }),
      );

      expect(await store.findIdentityCheck(CHECK_ID)).toEqual(check);
      expect((await store.findArmedChecksAtReader(5, new Date())).map((row) => row.id)).toEqual([CHECK_ID]);
      expect(await store.findIdentityCheck('8b3f1c2e-0000-4000-8000-0000000000ff')).toBeNull();
    });

    it('passes an armed check once, and not after its window', async () => {
      await store.createIdentityCheck(newCheck());
      await store.createIdentityCheck(
        newCheck({ id: '8b3f1c2e-0000-4000-8000-000000000002', armedUntil: minutes(-1) }),
      );

      const results = await Promise.all([
        store.markIdentityCheckPassed(CHECK_ID, 9, new Date(), new Date()),
        other.markIdentityCheckPassed(CHECK_ID, 9, new Date(), new Date()),
      ]);

      expect(results.filter(Boolean)).toHaveLength(1);
      expect(await store.findIdentityCheck(CHECK_ID)).toMatchObject({ status: 'passed', cardId: 9 });
      expect(
        await store.markIdentityCheckPassed('8b3f1c2e-0000-4000-8000-000000000002', 9, new Date(), new Date()),
      ).toBe(false);
      expect(await store.findArmedChecksAtReader(5, new Date())).toEqual([]);
    });

    it('spends a passed check once, for its administrator and user only', async () => {
      await store.createIdentityCheck(passed());
      const notBefore = new Date(Date.now() - 600_000);

      expect(await store.consumeIdentityCheck(CHECK_ID, 3, 2, notBefore)).toBeNull();
      expect(await store.consumeIdentityCheck(CHECK_ID, 1, 3, notBefore)).toBeNull();
      const spent = await Promise.all([
        store.consumeIdentityCheck(CHECK_ID, 1, 2, notBefore),
        other.consumeIdentityCheck(CHECK_ID, 1, 2, notBefore),
        store.consumeIdentityCheck(CHECK_ID, 1, 2, notBefore),
      ]);

      expect(spent.filter(Boolean)).toHaveLength(1);
      expect(spent.find(Boolean)).toMatchObject({ readerId: 5, cardId: 9, adminId: 1, userId: 2 });
      expect(await store.consumeIdentityCheck(CHECK_ID, 1, 2, notBefore)).toBeNull();
      expect((await store.findIdentityCheck(CHECK_ID))?.status).toBe('used');
    });

    it('refuses a check that is still armed, or was passed before the validity window', async () => {
      await store.createIdentityCheck(newCheck());
      expect(await store.consumeIdentityCheck(CHECK_ID, 1, 2, new Date(Date.now() - 600_000))).toBeNull();

      await first.getRepository(TwoFactorIdentityCheck).clear();
      await store.createIdentityCheck(passed({ passedAt: new Date(Date.now() - 700_000) }));
      expect(await store.consumeIdentityCheck(CHECK_ID, 1, 2, new Date(Date.now() - 600_000))).toBeNull();
    });

    it('cancels an armed check by ending its window, and leaves a passed one alone', async () => {
      await store.createIdentityCheck(newCheck());
      await store.createIdentityCheck(passed({ id: '8b3f1c2e-0000-4000-8000-000000000002', readerId: 6 }));

      await store.cancelIdentityCheck(CHECK_ID);
      await store.cancelIdentityCheck('8b3f1c2e-0000-4000-8000-000000000002');

      expect(await store.findArmedChecksAtReader(5, new Date())).toEqual([]);
      expect((await store.findIdentityCheck('8b3f1c2e-0000-4000-8000-000000000002'))?.status).toBe('passed');
    });
  });
});
