import { ClusterService } from '../../cluster/cluster.service';
import { ExecutionContext, Logger, ValidationPipe } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { AuthenticationType, type UserAccount } from '@attraccess/application-models';
import { DualAuthGuard, EffectivePermissionsGuard, SessionOnlyGuard } from '@attraccess/plugins-backend-sdk';
import request from 'supertest';
import { AUDIT_RECORDER } from '../../audit/recorder/audit-event';
import type { TransactionScope } from '../../database/unit-of-work';
import { UNIT_OF_WORK } from '../../database/unit-of-work';
import { EmailService } from '../../email/email.service';
import { TokenHashService } from '../../encryption/token-hash.service';
import { LicenseService } from '../../license/license.service';
import { MetricsService } from '../../metrics/metrics.service';
import { RATE_LIMIT_DEFAULTS } from '../../settings/constants';
import { SettingsService } from '../../settings/settings.service';
import { AuthService } from '../auth/auth.service';
import { CurrentPasswordCheckService } from '../auth/identity-check/current-password-check.service';
import { SelfIdentityCheckService } from '../auth/identity-check/self-identity-check.service';
import { CREDENTIAL_STORE } from '../auth/credentials/credential-store.port';
import { SessionService } from '../auth/session.service';
import { RecoveryNoticesService } from '../auth/two-factor-recovery/recovery-notices.service';
import { TWO_FACTOR_RECOVERY_STORE } from '../auth/two-factor-recovery/two-factor-recovery-store.port';
import { TwoFactorService } from '../auth/two-factor.service';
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
import { OwnAccountService } from './own-account.service';
import { SignupDomainService } from './signup-domain.service';
import { UnverifiedEmailChangeService } from './unverified-email-change.service';
import { UserAdministrationService } from './user-administration.service';
import { UserPasswordService } from './user-password.service';
import { UserProfileController } from './user-profile.controller';
import { UserRegistrationService } from './user-registration.service';
import { USER_STORE } from './user-store.port';
import { UsersRegistrationController } from './users-registration.controller';
import { UsersService } from './users.service';

/**
 * The mail limits over HTTP: real controllers, guards, interceptors and services. Only persistence, outbound mail and
 * the sign-in guards are fakes.
 */

/** The fail2ban filter of docs/en/settings/security.md. */
const FAIL2BAN =
  /auth\.failed type=(?:login|register|password_reset_request|verification_email_resend|unverified_email_change|password_reset_complete|sso_link_account) outcome=(?!dependency_failure )\S+ ip=/;
const PASSWORD = 'Correct-Hummingbird-9!plate';
const NEUTRAL = { status: 201, body: { message: 'OK' } };
const TOO_MANY = { statusCode: 429, message: 'TooManyAuthAttempts', retryAfterSeconds: expect.any(Number) };

describe('mails that people can trigger (HTTP)', () => {
  let app: NestExpressApplication;
  let store: InMemoryUserStore;
  let email: Record<
    | 'assertSmtpConfigured'
    | 'sendPasswordResetEmail'
    | 'sendVerificationEmail'
    | 'sendPasswordChangedEmail'
    | 'sendDeleteAccountConfirmationEmail',
    jest.Mock
  >;
  let logged: string[];
  let addCredential: jest.Mock;
  /** The signed-in user of the `me/*` routes. */
  let signedIn: { id: number; effectivePermissions?: Set<string> } | undefined;

  beforeEach(async () => {
    signedIn = undefined;
    logged = [];
    for (const level of ['log', 'warn', 'error'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation((...parts: unknown[]) => {
        logged.push(parts.map(String).join(' '));
      });
    }
    store = new InMemoryUserStore();
    addCredential = jest.fn(async () => ({ id: 1 }));
    email = {
      assertSmtpConfigured: jest.fn().mockResolvedValue(undefined),
      sendPasswordResetEmail: jest.fn().mockResolvedValue(undefined),
      sendVerificationEmail: jest.fn().mockResolvedValue(undefined),
      sendPasswordChangedEmail: jest.fn().mockResolvedValue(undefined),
      sendDeleteAccountConfirmationEmail: jest.fn().mockResolvedValue(undefined),
    };

    /** Restores the users when the work fails, as the database does. */
    class RollingBackUnitOfWork extends FakeUnitOfWork {
      override async run<T>(work: (scope: TransactionScope) => Promise<T>): Promise<T> {
        const before = structuredClone(store.users);
        return super.run(work).catch((error: unknown) => {
          store.users = before;
          throw error;
        });
      }
    }

    const moduleRef = await Test.createTestingModule({
      controllers: [UsersRegistrationController, UserProfileController],
      providers: [
        UserPasswordService,
        UserRegistrationService,
        UnverifiedEmailChangeService,
        OwnAccountService,
        AuthService,
        SignupDomainService,
        UsersService,
        UserAccounts,
        UserDirectory,
        BruteForceProtectionService,
        { provide: ClusterService, useValue: ClusterService.local() },
        AuthRateLimitInterceptor,
        AuthAuditLogger,
        MailRequestLimitService,
        Reflector,
        // The identity check has its own spec; here only the mail behind it matters.
        { provide: SelfIdentityCheckService, useValue: { assertConfirmed: async () => undefined } },
        { provide: CurrentPasswordCheckService, useValue: {} },
        {
          provide: SessionService,
          useValue: { revokeAllUserSessions: jest.fn(), removeSessionsOfDeletedUser: jest.fn() },
        },
        { provide: USER_STORE, useValue: store },
        { provide: UNIT_OF_WORK, useValue: new RollingBackUnitOfWork() },
        { provide: RBAC_STORE, useValue: {} },
        {
          provide: ACCOUNT_LOCKOUT_STORE,
          useValue: { recordFailureStreak: jest.fn(), lockAccount: jest.fn(), clearLockout: jest.fn() },
        },
        { provide: SettingsService, useValue: { getRateLimitPolicy: async () => RATE_LIMIT_DEFAULTS } },
        {
          provide: CREDENTIAL_STORE,
          useValue: {
            add: addCredential,
            findLocalPasswordHash: jest.fn(async () => null),
            replaceLocalPassword: jest.fn(),
          },
        },
        { provide: EmailService, useValue: email },
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn().mockResolvedValue({ status: 'recorded' }) } },
        { provide: TwoFactorService, useValue: { getStatus: async () => ({ enabled: false }) } },
        {
          provide: TWO_FACTOR_RECOVERY_STORE,
          useValue: {
            getUserState: async () => ({ adminCodeIssuedAt: null }),
            markPasswordResetByEmail: async () => undefined,
          },
        },
        { provide: RecoveryNoticesService, useValue: { passwordResetBlocked: jest.fn() } },
        { provide: UserAdministrationService, useValue: {} },
        { provide: TokenHashService, useValue: { hashToken: (token: string) => `hashed:${token}` } },
        { provide: LicenseService, useValue: { verifyLicense: jest.fn() } },
        {
          provide: MetricsService,
          useValue: {
            usersRegisteredTotal: { inc: jest.fn() },
            usersTotal: { inc: jest.fn() },
            usersPerLocale: { inc: jest.fn() },
          },
        },
        { provide: RbacService, useValue: { assignRoleByKey: jest.fn(), assignDefaultRoles: jest.fn() } },
        {
          provide: PasswordPolicyService,
          useValue: {
            validate: async () => ({ ok: true }),
            resolveRole: async () => null,
            getEffectivePolicy: async () => ({ historySize: 0 }),
          },
        },
      ],
    })
      .overrideProvider(SignupDomainService)
      .useValue({ assertEmailDomainAllowed: jest.fn() })
      .overrideGuard(DualAuthGuard)
      .useValue({
        canActivate: (context: ExecutionContext) => {
          Object.assign(context.switchToHttp().getRequest(), { user: signedIn, authSession: { id: 'session' } });
          return !!signedIn;
        },
      })
      .overrideGuard(EffectivePermissionsGuard)
      .useValue({ canActivate: () => true })
      .overrideGuard(SessionOnlyGuard)
      .useValue({ canActivate: () => true })
      .compile();

    // The password check of change-unverified-email has its own spec; here only the mail behind it matters.
    jest
      .spyOn(moduleRef.get(AuthService), 'validateAuthenticationDetails')
      .mockImplementation(
        async (_id, options) => 'password' in options.details && options.details.password === PASSWORD,
      );

    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
    app.set('trust proxy', true); // lets a test pick its client IP via X-Forwarded-For
    await app.listen(0, '127.0.0.1');
  });

  afterEach(async () => {
    await app?.close();
    jest.restoreAllMocks();
  });

  /** Waits for the work behind the answers given so far. */
  const settled = async () => {
    await app.get(UserPasswordService).mailRequests.settled();
    await app.get(UserRegistrationService).mailRequests.settled();
  };

  let nextIp = 0;
  /** Every request comes from its own IP unless the test names one, so only the mailbox limits apply. */
  const post = (path: string, body: object, ip = `198.51.100.${(nextIp = (nextIp + 1) % 250)}`) =>
    request(app.getHttpServer()).post(`/users/${path}`).set('X-Forwarded-For', ip).send(body);
  const patchMyEmail = (address: string) =>
    request(app.getHttpServer()).patch('/users/me/email').send({ email: address });

  const seed = (overrides: Partial<UserAccount> = {}) =>
    store.seed({ username: 'jane', email: 'jane@example.org', ...overrides })[0];
  const stored = (id: number) => store.users.find((user) => user.id === id);
  const smtpDown = () => Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' });

  describe.each([
    {
      route: 'reset-password',
      mail: 'sendPasswordResetEmail' as const,
      token: 'passwordResetToken' as const,
      verified: true,
    },
    {
      route: 'resend-verification-email',
      mail: 'sendVerificationEmail' as const,
      token: 'emailVerificationToken' as const,
      verified: false,
    },
  ])('POST $route', ({ route, mail, token, verified }) => {
    const answer = async (address: string) => {
      const { status, body } = await post(route, { email: address });
      return { status, body };
    };

    it('answers known, unknown, SSO, disabled, verified, over-limit and mail-down the same', async () => {
      seed({ isEmailVerified: verified });
      seed({ username: 'off', email: 'off@example.org', isEmailVerified: verified, isDisabled: true });
      seed({ username: 'other', email: 'other@example.org', isEmailVerified: !verified });
      seed({
        username: 'sso',
        email: 'sso@example.org',
        isEmailVerified: verified,
        authenticationDetails: [{ type: AuthenticationType.SSO }] as never,
      });

      for (const address of ['jane', 'nobody', 'sso', 'off', 'other']) {
        expect(await answer(`${address}@example.org`)).toEqual(NEUTRAL);
      }
      for (let i = 0; i < 6; i += 1) expect(await answer('jane@example.org')).toEqual(NEUTRAL);
      email[mail].mockRejectedValue(smtpDown());
      expect(await answer('off@example.org')).toEqual(NEUTRAL);
      await settled();
    });

    it('answers before the account is looked up and before the mail is sent', async () => {
      seed({ isEmailVerified: verified });
      let sent: () => void;
      email[mail].mockReturnValue(new Promise<void>((resolve) => (sent = resolve)));
      let look: () => void;
      const findUser = store.findUser.bind(store);
      jest.spyOn(store, 'findUser').mockImplementationOnce(async (lookup) => {
        await new Promise<void>((resolve) => (look = resolve));
        return findUser(lookup);
      });

      expect(await answer('jane@example.org')).toEqual(NEUTRAL);
      expect(email[mail]).not.toHaveBeenCalled();

      const mailStarted = new Promise<void>((resolve) =>
        email[mail].mockImplementation(() => {
          resolve();
          return new Promise<void>((done) => (sent = done));
        }),
      );
      look();
      await mailStarted;
      sent();
      await settled();
    });

    it('still sends the mail to a disabled account', async () => {
      seed({ isEmailVerified: verified, isDisabled: true });
      await answer('jane@example.org');
      await settled();
      expect(email[mail]).toHaveBeenCalledTimes(1);
    });

    it('sends the mails of one address one after the other, so the newest link arrives last', async () => {
      const user = seed({ isEmailVerified: verified });
      let finishFirst: () => void;
      const firstStarted = new Promise<void>((started) =>
        email[mail].mockImplementationOnce(() => {
          started();
          return new Promise<void>((done) => (finishFirst = done));
        }),
      );
      await answer('jane@example.org');
      await firstStarted;
      const first = stored(user.id)[token];

      const lookups = jest.spyOn(store, 'findUser');
      await answer('Jane@example.org');
      expect(lookups).not.toHaveBeenCalled();
      expect(stored(user.id)[token]).toBe(first);

      finishFirst();
      await settled();
      expect(email[mail]).toHaveBeenCalledTimes(2);
      expect(stored(user.id)[token]).toBe(`hashed:${email[mail].mock.calls[1][1]}`);
    });

    it('gives everyone the same 400 while mail is not configured', async () => {
      seed({ isEmailVerified: verified });
      email.assertSmtpConfigured.mockRejectedValue(new Error('SMTP configuration not set'));

      const known = await answer('jane@example.org');
      expect(known.status).toBe(400);
      expect(await answer('nobody@example.org')).toEqual(known);
      await settled();
      expect(email[mail]).not.toHaveBeenCalled();
    });

    it('sends 5 mails an hour and keeps the newest link when more are requested', async () => {
      const user = seed({ isEmailVerified: verified });

      for (let i = 0; i < 5; i += 1) {
        await answer('jane@example.org');
        await settled();
      }
      const newest = stored(user.id)[token];
      expect(newest).toBe(`hashed:${email[mail].mock.calls[4][1]}`);

      expect(await answer(' JANE@example.org '.trim())).toEqual(NEUTRAL);
      await settled();

      expect(email[mail]).toHaveBeenCalledTimes(5);
      expect(stored(user.id)[token]).toBe(newest);
      const refusal = logged.filter((line) => line.includes('Mail limit of a mailbox reached'));
      expect(refusal).toHaveLength(1);
      expect(refusal[0]).not.toMatch(/example\.org/i);
      expect(logged.some((line) => FAIL2BAN.test(line))).toBe(false);
    });

    it('does not let parallel requests exceed the limit', async () => {
      seed({ isEmailVerified: verified });
      await Promise.all(Array.from({ length: 12 }, () => answer('jane@example.org')));
      await settled();
      expect(email[mail]).toHaveBeenCalledTimes(5);
    });

    it('stops at 10 mails in 24 hours', async () => {
      seed({ isEmailVerified: verified });
      const start = Date.now();
      const clock = jest.spyOn(Date, 'now');
      for (let hour = 0; hour < 4; hour += 1) {
        clock.mockReturnValue(start + hour * 3_600_000);
        for (let i = 0; i < 6; i += 1) await answer('jane@example.org');
        await settled();
      }
      expect(email[mail]).toHaveBeenCalledTimes(10);
    });

    it('does not count mails that could not be sent, and logs the failure without the address', async () => {
      const user = seed({ isEmailVerified: verified });
      email[mail].mockRejectedValue(new Error('550 mailbox jane@example.org unavailable'));
      for (let i = 0; i < 7; i += 1) await answer('jane@example.org');
      await settled();
      expect(email[mail]).toHaveBeenCalledTimes(7);

      const failures = logged.filter((line) => line.includes(`user ID: ${user.id}`));
      expect(failures).toHaveLength(7);
      expect(failures.join()).toContain('550 mailbox [address] unavailable');
      expect(failures.join()).not.toContain('jane@example.org');
    });
  });

  it('stores no reset token for an SSO account and sends nothing, but still resends its verification', async () => {
    const user = seed({
      isEmailVerified: false,
      authenticationDetails: [{ type: AuthenticationType.SSO }] as never,
    });

    await post('reset-password', { email: user.email });
    await settled();
    expect(stored(user.id).passwordResetToken).toBeNull();
    expect(email.sendPasswordResetEmail).not.toHaveBeenCalled();

    await post('resend-verification-email', { email: user.email });
    await settled();
    expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it('lets the 5th link reset the password after a 6th request, and then counts from zero', async () => {
    const user = seed();
    const requestReset = async () => {
      await post('reset-password', { email: user.email });
      await settled();
    };
    for (let i = 0; i < 6; i += 1) await requestReset();
    const link = email.sendPasswordResetEmail.mock.calls[4][1];

    const reset = await post(`${user.id}/change-password-by-token`, { token: link, password: PASSWORD });
    expect(reset.status).toBe(201);

    await requestReset();
    expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(6);
  });

  it('counts reset and verification mails separately', async () => {
    const user = seed({ isEmailVerified: false });
    for (let i = 0; i < 6; i += 1) await post('reset-password', { email: user.email });
    await post('resend-verification-email', { email: user.email });
    await settled();
    expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(5);
    expect(email.sendVerificationEmail).toHaveBeenCalledTimes(1);
  });

  it('keeps the counts when a wrong token is used', async () => {
    const user = seed({ isEmailVerified: false });
    for (const route of ['reset-password', 'resend-verification-email']) {
      for (let i = 0; i < 5; i += 1) await post(route, { email: user.email });
    }
    await settled();

    const reset = await post(`${user.id}/change-password-by-token`, { token: 'wrong', password: PASSWORD });
    expect(reset.status).toBe(403);
    expect((await post('verify-email', { email: user.email, token: 'wrong' })).status).toBeGreaterThanOrEqual(400);
    const invitation = { email: user.email, token: 'wrong', password: PASSWORD };
    const refused = await post('accept-invitation', invitation);
    expect(refused.status).toBe(401);
    expect(refused.body).toMatchObject({ message: 'UserEmailInvalidVerificationTokenException' });
    expect(refused.body).not.toHaveProperty('policyErrors');

    await post('reset-password', { email: user.email });
    await post('resend-verification-email', { email: user.email });
    await settled();
    expect(email.sendPasswordResetEmail).toHaveBeenCalledTimes(5);
    expect(email.sendVerificationEmail).toHaveBeenCalledTimes(5);
  });

  it('ends a reset link when the address changes: it went to the old mailbox', async () => {
    const user = seed();
    await post('reset-password', { email: user.email });
    await settled();
    const link = email.sendPasswordResetEmail.mock.calls[0][1];

    signedIn = { id: user.id };
    expect((await patchMyEmail('new@example.org')).status).toBe(200);

    expect(stored(user.id).passwordResetToken).toBeNull();
    const reset = await post(`${user.id}/change-password-by-token`, { token: link, password: PASSWORD });
    expect(reset.status).toBe(403);
  });

  it('counts verification mails from zero after an invitation was accepted', async () => {
    const user = seed({ isEmailVerified: false });
    for (let i = 0; i < 5; i += 1) await post('resend-verification-email', { email: user.email });
    await settled();
    const token = email.sendVerificationEmail.mock.calls[4][1];

    // A refused password answers with its reasons, and neither uses up the link nor resets the count.
    const policyErrors = [{ code: 'MIN_LENGTH' as const, params: { min: 12, actual: 3 } }];
    jest.spyOn(app.get(PasswordPolicyService), 'validate').mockResolvedValueOnce({ ok: false, errors: policyErrors });
    const refused = await post('accept-invitation', { email: user.email, token, password: PASSWORD });
    expect(refused.status).toBe(400);
    expect(refused.body).toMatchObject({ policyErrors });
    expect(() => app.get(MailRequestLimitService).takeMail('verification', user.email)).toThrow();

    const accepted = await post('accept-invitation', { email: user.email, token, password: PASSWORD });
    expect(accepted.status).toBeLessThan(300);

    expect(() => app.get(MailRequestLimitService).takeMail('verification', user.email)).not.toThrow();
  });

  it('counts verification mails from zero after the address was verified', async () => {
    const user = seed({ isEmailVerified: false });
    const resend = async () => {
      await post('resend-verification-email', { email: user.email });
      await settled();
    };
    for (let i = 0; i < 6; i += 1) await resend();
    const link = email.sendVerificationEmail.mock.calls[4][1];
    expect((await post('verify-email', { email: 'JANE@example.org', token: link })).status).toBe(201);

    stored(user.id).isEmailVerified = false;
    await resend();
    expect(email.sendVerificationEmail).toHaveBeenCalledTimes(6);
  });

  describe('per sender', () => {
    it('answers the 31st reset, resend or change request with 429, known address or not', async () => {
      seed();
      const ip = '203.0.113.7';
      for (let i = 0; i < 15; i += 1) {
        expect((await post('reset-password', { email: `a${i}@example.org` }, ip)).status).toBe(201);
        expect((await post('resend-verification-email', { email: `a${i}@example.org` }, ip)).status).toBe(201);
      }

      const refused = [
        await post('reset-password', { email: 'jane@example.org' }, ip),
        await post('reset-password', { email: 'nobody@example.org' }, ip),
        await post('resend-verification-email', { email: 'jane@example.org' }, ip),
        await post('change-unverified-email', { identifier: 'x', password: 'x', newEmail: 'x@example.org' }, ip),
        await post('resend-verification-email-by-credentials', { identifier: 'x', password: 'x' }, ip),
      ];
      for (const { status, body, headers } of refused) {
        expect(status).toBe(429);
        expect(body).toEqual(TOO_MANY);
        expect(headers['retry-after']).toBe(String(body.retryAfterSeconds));
      }
      expect((await post('reset-password', { email: 'jane@example.org' }, '203.0.113.8')).status).toBe(201);
      await settled();
    });

    it('answers the 61st registration of an hour with 429, counting refused ones too', async () => {
      // One /64 is one sender. Invalid bodies count here but are refused before the failure limiter sees them.
      for (let i = 0; i < 60; i += 1)
        app.get(MailRequestLimitService).countRequest('registration', '2001:db8:0:1::/64');
      const refused = await post('', { email: 'nonsense' }, '2001:db8:0:1::5');
      expect(refused.status).toBe(429);
      expect(refused.body).toEqual(TOO_MANY);
      expect((await post('', { email: 'nonsense' }, '2001:db8:0:2::5')).status).toBe(400);
    });

    it('shares 10 requests an hour between the own email change and the deletion mail, per user', async () => {
      const user = seed();
      signedIn = { id: user.id, effectivePermissions: new Set(['users.update']) };
      const requestDeletion = () => request(app.getHttpServer()).post('/users/me/delete-request');
      for (let i = 0; i < 5; i += 1) {
        expect((await patchMyEmail(`jane${i}@example.org`)).status).toBe(200);
        expect((await requestDeletion()).status).toBe(201);
      }

      for (const refused of [await patchMyEmail('more@example.org'), await requestDeletion()]) {
        expect(refused.status).toBe(429);
        expect(refused.body).toEqual(TOO_MANY);
        expect(refused.headers['retry-after']).toBe(String(refused.body.retryAfterSeconds));
      }
      signedIn = { id: seed({ username: 'other', email: 'other@example.org' }).id };
      expect((await requestDeletion()).status).toBe(201);
      signedIn = undefined;
      expect((await requestDeletion()).status).toBe(403);
    });
  });

  describe('per mailbox, for requests that say so', () => {
    const useUp = (address: string) => {
      for (let i = 0; i < 5; i += 1) app.get(MailRequestLimitService).takeMail('verification', address);
      logged.length = 0;
    };
    const register = (ip?: string, address = 'new@example.org') =>
      post('', { username: 'newbie', email: address, password: PASSWORD, strategy: 'local_password' }, ip);

    const expectRefused = (response: { status: number; body: unknown; headers: Record<string, string> }) => {
      expect(response.status).toBe(429);
      expect(response.body).toEqual(TOO_MANY);
      expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
      expect(logged.join('\n')).not.toMatch(FAIL2BAN);
      expect(email.sendVerificationEmail).not.toHaveBeenCalled();
    };

    it('refuses a registration, keeps nothing and does not hold it against the IP', async () => {
      useUp('new@example.org');
      const failures = jest.spyOn(app.get(BruteForceProtectionService), 'recordFailure');

      for (let i = 0; i < 6; i += 1) expectRefused(await register('203.0.113.9'));

      expect(store.users).toEqual([]);
      expect(failures).not.toHaveBeenCalled();
    });

    it('registers normally, and gives the mail back when it cannot be sent', async () => {
      email.sendVerificationEmail.mockRejectedValue(smtpDown());
      for (let i = 0; i < 6; i += 1) expect((await register()).status).toBe(503);
      expect(store.users).toEqual([]);

      email.sendVerificationEmail.mockResolvedValue(undefined);
      expect((await register()).status).toBe(201);
      expect(store.users).toHaveLength(1);
    });

    it('gives the mail back when the account cannot be stored', async () => {
      addCredential.mockRejectedValue(new Error('write failed'));
      for (let i = 0; i < 6; i += 1) expect((await register()).status).toBe(500);
      addCredential.mockResolvedValue({ id: 1 });
      expect((await register()).status).toBe(201);
    });

    it('gives the mail of an own email change back when sending or storing fails', async () => {
      const user = seed();
      signedIn = { id: user.id };
      email.sendVerificationEmail.mockRejectedValue(smtpDown());
      for (let i = 0; i < 3; i += 1) expect((await patchMyEmail('new@example.org')).status).toBe(503);
      email.sendVerificationEmail.mockResolvedValue(undefined);
      for (let i = 0; i < 3; i += 1) {
        store.failNextUpdateWith = new Error('write failed');
        expect((await patchMyEmail('new@example.org')).status).toBe(500);
      }

      // All 5 are still free.
      for (let i = 0; i < 5; i += 1) app.get(MailRequestLimitService).takeMail('verification', 'new@example.org');
    });

    it('gives the mail back when the link to an unchanged address cannot be sent', async () => {
      seed({ isEmailVerified: false });
      const requestLink = () =>
        post('change-unverified-email', { identifier: 'jane', password: PASSWORD, newEmail: 'jane@example.org' });
      email.sendVerificationEmail.mockRejectedValue(smtpDown());
      for (let i = 0; i < 6; i += 1) expect((await requestLink()).status).toBe(503);
      email.sendVerificationEmail.mockResolvedValue(undefined);
      expect((await requestLink()).status).toBe(200);
    });

    it('does not count an own email change to a taken address', async () => {
      seed({ username: 'other', email: 'new@example.org' });
      signedIn = { id: seed().id };
      for (let i = 0; i < 6; i += 1) expect((await patchMyEmail('new@example.org')).status).toBe(400);
      expect(() => app.get(MailRequestLimitService).takeMail('verification', 'new@example.org')).not.toThrow();
    });

    it('does not count a registration whose address is taken', async () => {
      seed({ email: 'new@example.org' });
      for (let i = 0; i < 6; i += 1) expect((await register()).status).toBe(400);
    });

    it.each(['jane@example.org', 'other@example.org'])(
      'refuses change-unverified-email to %s and changes nothing',
      async (newEmail) => {
        const user = seed({ isEmailVerified: false, emailVerificationToken: 'hashed:original' });
        useUp(newEmail);

        expectRefused(await post('change-unverified-email', { identifier: 'jane', password: PASSWORD, newEmail }));

        expect(stored(user.id)).toEqual(user);
      },
    );

    it('refuses the own email change and changes nothing, unless the user may change any address', async () => {
      const user = seed();
      useUp('new@example.org');
      signedIn = { id: user.id };

      expectRefused(await patchMyEmail('new@example.org'));
      expect(stored(user.id)).toEqual(user);

      signedIn = { id: user.id, effectivePermissions: new Set(['users.update']) };
      expect((await patchMyEmail('new@example.org')).status).toBe(200);
      expect(stored(user.id).email).toBe('new@example.org');
    });
  });
});
