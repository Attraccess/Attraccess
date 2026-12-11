import { ConfigService } from '@nestjs/config';
import { TokenHashService } from '../../../encryption/token-hash.service';
import { AdminRecoveryService } from './admin-recovery.service';
import { RecoveryCodesService } from './recovery-codes.service';
import type { RecoveryRequestRecord } from './two-factor-recovery-store.port';

export const DAY = 24 * 3_600_000;
export const ADMIN = { id: 1, username: 'admin', firstName: 'Ada', lastName: 'Admin' };
export const origin = {
  actor: { id: 1, authenticationMethod: 'session' as const },
  request: { ipAddress: '127.0.0.1' },
};
export const REASON = 'Lost the phone at the hackathon';

export const account = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  username: `user${id}`,
  firstName: null,
  lastName: null,
  isDisabled: false,
  ...extra,
});

export const openRequest = (extra: Partial<RecoveryRequestRecord> = {}): RecoveryRequestRecord => ({
  id: 50,
  userId: 2,
  requesterId: 1,
  method: 'in_person',
  reason: REASON,
  readerId: null,
  cardId: null,
  status: 'pending',
  createdAt: new Date(),
  expiresAt: new Date(Date.now() + DAY),
  deciderId: null,
  decisionNote: null,
  decidedAt: null,
  approvalExpiresAt: null,
  ...extra,
});

/** The doubles of an AdminRecoveryService with administrators 1 (the actor), 3 and 4, and user 2 as the target. */
export function adminRecoveryFixture() {
  const store = {
    getUserState: jest.fn(),
    consumeIdentityCheck: jest.fn(),
    cancelOpenRequests: jest.fn().mockResolvedValue(undefined),
    createRequest: jest.fn(),
    findRequest: jest.fn(),
    findOpenRequest: jest.fn(),
    decideRequest: jest.fn(),
    markRequestIssued: jest.fn(),
    issueAdminCode: jest.fn().mockResolvedValue(undefined),
    markAdminCodeIssued: jest.fn().mockResolvedValue(undefined),
    findActiveAdminCode: jest.fn(),
    countUnusedRecoveryCodes: jest.fn().mockResolvedValue(10),
  };
  const totp = { find: jest.fn() };
  const audit = { record: jest.fn().mockResolvedValue({ status: 'recorded' }) };
  const accounts = new Map<number, ReturnType<typeof account>>();
  const usersService = {
    findOne: jest.fn(async ({ id }: { id: number }) => accounts.get(id) ?? null),
    isSSOUser: jest.fn().mockResolvedValue(false),
    updateOne: jest.fn().mockResolvedValue(undefined),
  };
  const permissions = new Map<number, Set<string>>();
  const rbac = {
    getEffectivePermissions: jest.fn(async (id: number) => permissions.get(id) ?? new Set<string>()),
    getUserIdsWithPermission: jest.fn(),
  };
  const sessions = { revokeAllUserSessions: jest.fn().mockResolvedValue(undefined) };
  const notices = {
    tellAdmins: jest.fn().mockResolvedValue(undefined),
    userWasReset: jest.fn().mockResolvedValue(undefined),
  };
  const tokenHash = new TokenHashService({
    get: () => ({ AUTH_SESSION_SECRET: 'secret' }),
  } as unknown as ConfigService);
  let service!: AdminRecoveryService;

  const noState = { passwordResetByEmailAt: null, passwordSetByAdminAt: null, adminCodeIssuedAt: null };
  const refusalsAudited = () =>
    audit.record.mock.calls
      .map(([event]) => event)
      .filter((event) => event.outcome === 'failed')
      .map((event) => event.details.refusal);

  beforeEach(() => {
    jest.clearAllMocks();
    accounts.clear();
    permissions.clear();
    for (const id of [1, 2, 3, 4]) accounts.set(id, account(id));
    permissions.set(2, new Set(['resources.use']));
    rbac.getUserIdsWithPermission.mockResolvedValue([1, 3, 4]);
    store.getUserState.mockResolvedValue({ ...noState, recoveryPending: false });
    store.findOpenRequest.mockResolvedValue(null);
    store.findActiveAdminCode.mockResolvedValue(null);
    totp.find.mockResolvedValue({ id: 9, userId: 2, enabledAt: new Date() });
    usersService.isSSOUser.mockResolvedValue(false);
    store.createRequest.mockImplementation(async (request) => openRequest({ ...request, id: 51 }));
    service = new AdminRecoveryService(
      store as never,
      totp as never,
      audit as never,
      usersService as never,
      rbac as never,
      sessions as never,
      new RecoveryCodesService(store as never, tokenHash),
      notices as never,
    );
  });

  return {
    store,
    totp,
    audit,
    accounts,
    usersService,
    permissions,
    rbac,
    sessions,
    notices,
    tokenHash,
    noState,
    refusalsAudited,
    get service() {
      return service;
    },
  };
}
