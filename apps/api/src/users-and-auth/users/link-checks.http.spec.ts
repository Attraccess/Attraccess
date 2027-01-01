import { Logger, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AuthenticationType, type UserAccount } from '@attraccess/application-models';
import request from 'supertest';
import { ClusterService } from '../../cluster/cluster.service';
import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import { UNIT_OF_WORK } from '../../database/unit-of-work';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { LicenseService } from '../../license/license.service';
import { MetricsService } from '../../metrics/metrics.service';
import { RATE_LIMIT_DEFAULTS } from '../../settings/constants';
import { SettingsService } from '../../settings/settings.service';
import { AuthService } from '../auth/auth.service';
import { CREDENTIAL_STORE } from '../auth/credentials/credential-store.port';
import { SessionService } from '../auth/session.service';
import { RecoveryNoticesService } from '../auth/two-factor-recovery/recovery-notices.service';
import { TWO_FACTOR_RECOVERY_STORE } from '../auth/two-factor-recovery/two-factor-recovery-store.port';
import { PasswordPolicyService } from '../password-policy/password-policy.service';
import { ACCOUNT_LOCKOUT_STORE } from '../rate-limiting/account-lockout.port';
import { AuthAuditLogger } from '../rate-limiting/auth-audit.logger';
import { AuthRateLimitInterceptor } from '../rate-limiting/auth-rate-limit.interceptor';
import { BruteForceProtectionService } from '../rate-limiting/brute-force.service';
import { MailRequestLimitService } from '../rate-limiting/mail-request-limit.service';
import { RBAC_STORE } from '../rbac/rbac.port';
import { RbacService } from '../rbac/rbac.service';
import { UserAccounts } from './accounts/user-accounts';
import { UserDirectory } from './directory/user-directory';
import { FakeUnitOfWork, InMemoryUserStore } from './fakes/in-memory-user-store.test-fixture';
import { SignupDomainService } from './signup-domain.service';
import { UnverifiedEmailChangeService } from './unverified-email-change.service';
import { UserPasswordService } from './user-password.service';
import { UserRegistrationService } from './user-registration.service';
import { USER_STORE } from './user-store.port';
import { UsersRegistrationController } from './users-registration.controller';
import { UsersService } from './users.service';

/** The pages behind email links over HTTP: only persistence and outbound mail are fakes. */

const PASSWORD = 'Correct-Hummingbird-9!plate';
const DAY = 24 * 3_600_000;

describe('checking the links of emails (HTTP)', () => {
  let app: NestExpressApplication;
  let store: InMemoryUserStore;
  let audit: jest.Mock;
  let lockout: Record<'recordFailureStreak' | 'lockAccount' | 'clearLockout', jest.Mock>;
  let recoveredAt: Date | null;
  let localPasswords: Set<number>;
  let logged: string[];

  beforeEach(async () => {
    logged = [];
    for (const level of ['log', 'warn', 'error', 'debug'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
        logged.push(parts.map(String).join(' '));
      });
    }
    store = new InMemoryUserStore();
    audit = jest.fn().mockResolvedValue({ status: 'recorded' });
    lockout = { recordFailureStreak: jest.fn(), lockAccount: jest.fn(), clearLockout: jest.fn() };
    recoveredAt = null;
    localPasswords = new Set();

    const moduleRef = await Test.createTestingModule({
      controllers: [UsersRegistrationController],
      providers: [
        UserPasswordService,
        UserRegistrationService,
        AuthService,
        UsersService,
        UserAccounts,
        UserDirectory,
        BruteForceProtectionService,
        AuthRateLimitInterceptor,
        AuthAuditLogger,
        MailRequestLimitService,
        Reflector,
        { provide: ClusterService, useValue: ClusterService.local() },
        { provide: UnverifiedEmailChangeService, useValue: {} },
        { provide: SignupDomainService, useValue: {} },
        { provide: USER_STORE, useValue: store },
        { provide: UNIT_OF_WORK, useValue: new FakeUnitOfWork() },
        { provide: RBAC_STORE, useValue: {} },
        { provide: ACCOUNT_LOCKOUT_STORE, useValue: lockout },
        { provide: SettingsService, useValue: { getRateLimitPolicy: async () => RATE_LIMIT_DEFAULTS } },
        {
          provide: CREDENTIAL_STORE,
          useValue: {
            findLocalPasswordHash: async (id: number) => (localPasswords.has(id) ? 'hash' : null),
            replaceLocalPassword: jest.fn(),
          },
        },
        { provide: EmailService, useValue: { sendPasswordChangedEmail: jest.fn() } },
        { provide: AUDIT_RECORDER, useValue: { record: audit } },
        { provide: SessionService, useValue: { revokeAllUserSessions: jest.fn() } },
        {
          provide: TWO_FACTOR_RECOVERY_STORE,
          useValue: {
            getUserState: async () => ({ adminCodeIssuedAt: recoveredAt }),
            markPasswordResetByEmail: async () => undefined,
          },
        },
        { provide: RecoveryNoticesService, useValue: {} },
        { provide: TokenHashService, useValue: { hashToken: (token: string) => `hashed:${token}` } },
        { provide: LicenseService, useValue: { verifyLicense: async () => undefined } },
        { provide: MetricsService, useValue: {} },
        { provide: RbacService, useValue: {} },
        {
          provide: PasswordPolicyService,
          useValue: {
            validate: async () => ({ ok: true }),
            resolveRole: async () => null,
            getEffectivePolicy: async () => ({ historySize: 0 }),
          },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.set('trust proxy', true);
    await app.listen(0, '127.0.0.1');
  });

  afterEach(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  const post = async (path: string, body: object, ip = '198.51.100.1') => {
    const response = await request(app.getHttpServer()).post(`/users/${path}`).set('X-Forwarded-For', ip).send(body);
    return { status: response.status, body: response.body };
  };
  const seed = (overrides: Partial<UserAccount> = {}) => {
    const user = store.seed({
      username: `user${store.users.length + 1}`,
      email: `user${store.users.length + 1}@example.org`,
      passwordResetToken: 'hashed:secret-token',
      passwordResetTokenExpiresAt: new Date(Date.now() + DAY),
      ...overrides,
    })[0];
    localPasswords.add(user.id);
    return user;
  };
  const invite = (overrides: Partial<UserAccount> = {}) => {
    const user = seed({
      isEmailVerified: false,
      emailVerificationToken: 'hashed:secret-token',
      emailVerificationTokenExpiresAt: new Date(Date.now() + DAY),
      ...overrides,
    });
    localPasswords.delete(user.id);
    return user;
  };
  const check = (userId: number, token = 'secret-token', ip?: string) =>
    post(`${userId}/check-password-reset-token`, { token }, ip);
  const change = (userId: number, token = 'secret-token') =>
    post(`${userId}/change-password-by-token`, { token, password: PASSWORD });

  describe('password reset link', () => {
    const badLinks = () => [
      { name: 'unknown user', userId: 999, token: 'secret-token' },
      {
        name: 'SSO user',
        userId: seed({ authenticationDetails: [{ type: AuthenticationType.SSO }] as never }).id,
        token: 'secret-token',
      },
      { name: 'wrong token', userId: seed().id, token: 'other-token' },
      { name: 'used token', userId: seed({ passwordResetToken: null }).id, token: 'secret-token' },
      {
        name: 'expired token',
        userId: seed({ passwordResetTokenExpiresAt: new Date(Date.now() - 1) }).id,
        token: 'secret-token',
      },
    ];

    it.each([
      ['check', check],
      ['change', change],
    ])('gives the same answer to every bad link on %s', async (_name, call) => {
      const answers = [];
      for (const link of badLinks()) answers.push(await call(link.userId, link.token));

      expect(answers).toEqual(
        answers.map(() => ({ status: 403, body: { statusCode: 403, error: 'Forbidden', message: 'Invalid token' } })),
      );
    });

    it('does not use up or record anything when a link is opened', async () => {
      const user = seed();

      expect(await check(user.id)).toEqual({ status: 200, body: { status: 'usable' } });
      expect(await check(user.id)).toEqual({ status: 200, body: { status: 'usable' } });
      expect(store.users[0].passwordResetToken).toBe('hashed:secret-token');
      expect(audit).not.toHaveBeenCalled();
      expect((await change(user.id)).status).toBe(201);
    });

    it('tells the holder of a working link about the block after a two-factor recovery', async () => {
      const user = seed();
      recoveredAt = new Date();

      expect(await check(user.id)).toEqual({ status: 200, body: { status: 'blockedAfterTwoFactorRecovery' } });
      expect((await check(user.id, 'other-token')).body.message).toBe('Invalid token');
    });

    it('counts dead links against the address only, with the higher limit', async () => {
      const user = seed();
      const tries = RATE_LIMIT_DEFAULTS.maxAttempts * 10;

      for (let i = 0; i < tries; i += 1) expect((await check(user.id, 'other-token')).status).toBe(403);
      await new Promise(setImmediate);

      expect(lockout.recordFailureStreak).not.toHaveBeenCalled();
      expect(lockout.lockAccount).not.toHaveBeenCalled();
      expect(audit).not.toHaveBeenCalled();
      expect((await check(user.id)).status).toBe(429);
      expect((await check(user.id, 'secret-token', '198.51.100.2')).status).toBe(200);
      expect(logged.join('\n')).not.toMatch(/secret-token|other-token/);
    });
  });

  describe('invitation link', () => {
    const checkInvitation = (email: string, token = 'secret-token') => post('check-invitation', { email, token });

    it('names the account of a working link and leaves the link usable', async () => {
      const user = invite();
      const answer = { status: 200, body: { username: user.username, email: user.email } };

      expect(await checkInvitation(user.email)).toEqual(answer);
      expect(await checkInvitation(user.email)).toEqual(answer);
      expect(store.users[0].emailVerificationToken).toBe('hashed:secret-token');
      expect(audit).not.toHaveBeenCalled();
    });

    it('gives the same answer without account data to every bad link', async () => {
      const withPassword = invite();
      localPasswords.add(withPassword.id);
      const expired = invite({ emailVerificationTokenExpiresAt: new Date(Date.now() - 1) });
      const used = invite({ emailVerificationToken: null });

      const answers = [
        await checkInvitation('nobody@example.org'),
        await checkInvitation(invite().email, 'other-token'),
        await checkInvitation(withPassword.email),
        await checkInvitation(expired.email),
        await checkInvitation(used.email),
      ];

      expect(answers).toEqual(
        answers.map(() => ({
          status: 401,
          body: { statusCode: 401, error: 'Unauthorized', message: 'UserEmailInvalidVerificationTokenException' },
        })),
      );
      expect(logged.join('\n')).not.toMatch(/secre|other/);
    });

    it('counts dead links with the higher limit of the address', async () => {
      const user = invite();

      for (let i = 0; i <= RATE_LIMIT_DEFAULTS.maxAttempts; i += 1) {
        expect((await checkInvitation(user.email, 'other-token')).status).toBe(401);
      }
      await new Promise(setImmediate);

      expect((await checkInvitation(user.email)).status).toBe(200);
    });
  });
});
