import { ClusterService } from '../../../cluster/cluster.service';
import { AUDIT_RECORDER } from '../../../audit/recorder/audit-event';
import { AuthenticationType, SSOProviderType } from '@attraccess/application-models';
import { ACCOUNT_LOCKOUT_STORE } from '../../rate-limiting/account-lockout.port';
import { SSO_LINK_SECRET_STORE } from './link-token-secret.port';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ModuleRef } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { CookieConfigService } from '../../../common/services/cookie-config.service';
import { EncryptionService } from '../../../encryption/encryption.service';
import { licenseStub } from '../../../license/license-stub.test-fixture';
import { LicenseService } from '../../../license/license.service';
import { MetricsService } from '../../../metrics/metrics.service';
import { SettingsService } from '../../../settings/settings.service';
import { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { AuthAuditLogger } from '../../rate-limiting/auth-audit.logger';
import { BruteForceProtectionService } from '../../rate-limiting/brute-force.service';
import { AccountLockedException } from '../../rate-limiting/exceptions';
import { RbacService } from '../../rbac/rbac.service';
import { SsoProviderRolesService } from '../../rbac/sso-provider-roles.service';
import { UsersService } from '../../users/users.service';
import { SsoProviderUsersService } from '../../users/sso-provider-users.service';
import { UserPasswordService } from '../../users/user-password.service';
import { AuthService } from '../auth.service';
import { SessionService } from '../session.service';
import { SESSION_STORE, SessionStore } from '../session-store/session-store';
import { MAX_LINK_TOKEN_PASSWORD_ATTEMPTS, SSOLinkTokenService } from './link-token.service';
import { OidcCookieStateStore } from './oidc/oidc-cookie-state-store';
import { SamlLoginCookie } from './saml/saml-login-cookie';
import { SSOOIDCGuard } from './oidc/oidc.guard';
import { SSOController } from './sso.controller';
import { SSOService } from './sso.service';
import { SSO_CONTROLLER_SERVICES } from './sso-controller.services';

const policy = {
  maxAttempts: 5,
  windowSeconds: 60,
  lockoutDurationSeconds: 120,
  exponentialBackoff: false,
  backoffMultiplier: 2,
};

/** Just enough of the store for the link token: an in-memory map with the same insert-if-absent semantics. */
function memoryStore(): Pick<SessionStore, 'getEphemeralState' | 'putEphemeralState' | 'incrementEphemeralCounter'> {
  const state = new Map<string, { value: string; expiresAt: number }>();
  const live = (key: string) => {
    const entry = state.get(key);
    return entry && entry.expiresAt > Date.now() ? entry : undefined;
  };
  return {
    getEphemeralState: async (key) => live(key)?.value ?? null,
    putEphemeralState: async (key, value, expiresAt) => {
      if (live(key)) return false;
      state.set(key, { value, expiresAt });
      return true;
    },
    incrementEphemeralCounter: async (key, expiresAt) => {
      const next = Number(live(key)?.value ?? 0) + 1;
      state.set(key, { value: String(next), expiresAt });
      return next;
    },
  };
}

describe('POST /auth/sso/link-account (HTTP integration)', () => {
  let app: NestExpressApplication;
  let tokens: SSOLinkTokenService;
  let auth: Record<string, jest.Mock>;
  let users: Record<string, jest.Mock>;
  let audit: { log: jest.Mock };
  let bruteForce: BruteForceProtectionService;
  let store: ReturnType<typeof memoryStore>;
  const instances: NestExpressApplication[] = [];
  const license = licenseStub();

  const lockoutStore = {
    recordFailureStreak: jest.fn().mockResolvedValue(undefined),
    lockAccount: jest.fn().mockResolvedValue(undefined),
    clearLockout: jest.fn().mockResolvedValue(undefined),
  };
  const makeUser = (id: number, email: string) => ({
    id,
    email,
    lockedUntil: null,
    authenticationDetails: [{ id: id * 10, type: AuthenticationType.LOCAL_PASSWORD }],
  });

  const issue = (email = 'alice@example.com', ssoSubject = 'sub-1') =>
    tokens.issue({ email, providerId: 1, providerType: SSOProviderType.OIDC, ssoSubject });
  const post = (linkToken: string, password: string, instance: NestExpressApplication = app) =>
    request(instance.getHttpServer()).post('/auth/sso/link-account').send({ linkToken, password });

  beforeEach(async () => {
    auth = {
      findSSOAuthenticationDetail: jest.fn().mockResolvedValue(null),
      validateAuthenticationDetails: jest.fn(
        async (_id: number, credentials: { details: { password: string } }) => credentials.details.password === 'right',
      ),
      findUserIdBySSO: jest.fn().mockResolvedValue(null),
      addAuthenticationDetails: jest.fn().mockResolvedValue(undefined),
      removeAuthenticationDetails: jest.fn().mockResolvedValue(undefined),
      updateSSOSubject: jest.fn(),
    };
    const known: Record<string, ReturnType<typeof makeUser>> = {
      'alice@example.com': makeUser(1, 'alice@example.com'),
      'bob@example.com': makeUser(2, 'bob@example.com'),
    };
    users = {
      findOne: jest.fn(async ({ email }: { email: string }) => known[email] ?? null),
      updateOne: jest.fn().mockResolvedValue(undefined),
    };
    audit = { log: jest.fn() };

    lockoutStore.lockAccount.mockClear();
    store = memoryStore();
    app = await startInstance(store);
    tokens = app.get(SSOLinkTokenService);
    bruteForce = app.get(BruteForceProtectionService);
  });

  /** One API instance: its own in-memory limiter and account queue, sharing `sharedStore` with any other instance. */
  async function startInstance(sharedStore: ReturnType<typeof memoryStore>): Promise<NestExpressApplication> {
    const moduleRef = await Test.createTestingModule({
      controllers: [SSOController],
      providers: [
        SSOLinkTokenService,
        BruteForceProtectionService,
        { provide: ClusterService, useValue: ClusterService.local() },
        SSOOIDCGuard,
        ...SSO_CONTROLLER_SERVICES,
        { provide: SESSION_STORE, useValue: sharedStore },
        { provide: AuthAuditLogger, useValue: audit },
        { provide: AuthService, useValue: auth },
        { provide: UsersService, useValue: users },
        { provide: SessionService, useValue: {} },
        { provide: SSOService, useValue: {} },
        { provide: CookieConfigService, useValue: {} },
        { provide: RbacService, useValue: {} },
        { provide: SsoProviderRolesService, useValue: {} },
        { provide: MetricsService, useValue: {} },
        { provide: SsoProviderUsersService, useValue: {} },
        { provide: UserPasswordService, useValue: {} },
        { provide: AUDIT_RECORDER, useValue: { record: jest.fn() } },
        { provide: OidcCookieStateStore, useValue: {} },
        { provide: SamlLoginCookie, useValue: {} },
        { provide: ModuleRef, useValue: { get: jest.fn() } },
        { provide: LicenseService, useValue: license.service },
        {
          // The origins a post-sign-in redirect may go to (ApprovedOriginsService is global in the app).
          provide: ApprovedOriginsService,
          useValue: {
            isApproved: jest.fn(async (origin: string) =>
              ['http://localhost:3000', 'https://app.example', 'https://app.example.com'].includes(origin),
            ),
          },
        },
        {
          provide: SettingsService,
          useValue: { getRateLimitPolicy: async () => policy, getUrl: async () => 'http://localhost' },
        },
        {
          provide: EncryptionService,
          useValue: {
            isEncrypted: () => true,
            decryptIfEncrypted: (value: string) => value,
            encrypt: (v: string) => v,
          },
        },
        {
          provide: SSO_LINK_SECRET_STORE,
          useValue: { read: async () => 'link-secret', replace: jest.fn(), createIfAbsent: jest.fn() },
        },
        { provide: ACCOUNT_LOCKOUT_STORE, useValue: lockoutStore },
      ],
    }).compile();

    const instance = moduleRef.createNestApplication<NestExpressApplication>();
    await instance.listen(0, '127.0.0.1');
    instances.push(instance);
    return instance;
  }

  afterEach(async () => {
    license.missing.clear();
    await Promise.all(instances.splice(0).map((instance) => instance.close()));
  });

  it('links once and rejects a replay of the same token', async () => {
    const token = await issue();

    const first = await post(token, 'right');
    const replay = await post(token, 'right');

    expect(first.status).toBe(201);
    expect(first.body).toEqual({ OK: true });
    expect(replay.status).toBe(401);
    expect(replay.body.message).toBe('LINK_TOKEN_USED');
    expect(auth.addAuthenticationDetails).toHaveBeenCalledTimes(1);
  });

  it('links nobody while the SSO module is missing, and keeps the token usable', async () => {
    const token = await issue();
    license.missing.add('sso');

    const refused = await post(token, 'right');

    expect(refused.status).toBe(403);
    expect(auth.validateAuthenticationDetails).not.toHaveBeenCalled();
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
    expect(auth.removeAuthenticationDetails).not.toHaveBeenCalled();

    license.missing.clear();
    expect((await post(token, 'right')).status).toBe(201);
  });

  it('links at most once for simultaneous requests with the same token on one instance', async () => {
    const token = await issue();

    // One instance queues attempts per account, so this proves the queue plus the used-marker re-check.
    const responses = await Promise.all([post(token, 'right'), post(token, 'right'), post(token, 'right')]);

    expect(responses.filter((response) => response.status === 201)).toHaveLength(1);
    expect(auth.addAuthenticationDetails).toHaveBeenCalledTimes(1);
  });

  it('links at most once when two instances sharing the store race on the same token', async () => {
    const other = await startInstance(store);
    const token = await issue();

    const responses = await Promise.all([post(token, 'right'), post(token, 'right', other)]);

    expect(responses.map((response) => response.status).sort()).toEqual([201, 401]);
    expect(auth.addAuthenticationDetails).toHaveBeenCalledTimes(1);
  });

  it('checks at most the allowed passwords per token across instances', async () => {
    const other = await startInstance(store);
    // A slow hash keeps both instances' first attempts in flight together, as bcrypt does in production.
    auth.validateAuthenticationDetails.mockImplementation(
      () => new Promise((resolve) => setTimeout(() => resolve(false), 50)),
    );
    const token = await issue();

    await Promise.all([app, other, app, other, app, other].map((instance) => post(token, 'wrong', instance)));

    expect(auth.validateAuthenticationDetails).toHaveBeenCalledTimes(MAX_LINK_TOKEN_PASSWORD_ATTEMPTS);
  });

  it('kills a token after the allowed wrong passwords, even when the next password is right', async () => {
    const token = await issue();
    for (let i = 0; i < MAX_LINK_TOKEN_PASSWORD_ATTEMPTS; i += 1) {
      expect((await post(token, 'wrong')).status).toBe(401);
    }

    const next = await post(token, 'right');

    expect(next.status).toBe(401);
    expect(next.body.message).toBe('LINK_TOKEN_EXHAUSTED');
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('answers 429 with Retry-After after maxAttempts failures from one IP against one account', async () => {
    for (let i = 0; i < policy.maxAttempts; i += 1) {
      expect((await post(await issue(), 'wrong')).status).toBe(401);
    }

    const blocked = await post(await issue(), 'right');

    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'sso_link_account', outcome: 'invalid_credentials' }),
    );
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ type: 'sso_link_account', outcome: 'rate_limited', reason: 'ip_throttled' }),
    );
  });

  it('counts wrong link passwords toward the account lockout shared with login', async () => {
    for (let i = 0; i < policy.maxAttempts; i += 1) {
      expect((await post(await issue(), 'wrong')).status).toBe(401);
    }

    await expect(bruteForce.assertAccountAllowed({ id: 1, lockedUntil: null })).rejects.toBeInstanceOf(
      AccountLockedException,
    );
    expect(lockoutStore.lockAccount).toHaveBeenCalledWith(1, expect.any(Date));
  });

  it('clears the IP and account counters after a successful link', async () => {
    for (let i = 0; i < policy.maxAttempts - 1; i += 1) await post(await issue(), 'wrong');
    expect((await post(await issue(), 'right')).status).toBe(201);

    const statuses: number[] = [];
    for (let i = 0; i < policy.maxAttempts - 1; i += 1) statuses.push((await post(await issue(), 'wrong')).status);

    expect(statuses).toEqual(Array(policy.maxAttempts - 1).fill(401));
  });

  it('does not let failures against one account throttle linking another account from the same IP', async () => {
    for (let i = 0; i < policy.maxAttempts; i += 1) {
      await post(await issue('alice@example.com'), 'wrong');
    }

    const bob = await post(await issue('bob@example.com', 'sub-bob'), 'right');

    expect(bob.status).toBe(201);
  });

  it('answers 423 with Retry-After for an account locked by failed logins', async () => {
    const token = await issue();
    // Locked through the account counter shared with login; no IP counter has been touched.
    for (let i = 0; i < policy.maxAttempts; i += 1) await bruteForce.recordFailure('login', '10.0.0.1', 1, 'alice');

    const locked = await post(token, 'right');

    expect(locked.status).toBe(423);
    expect(Number(locked.headers['retry-after'])).toBeGreaterThan(0);
    expect(auth.addAuthenticationDetails).not.toHaveBeenCalled();
  });

  it('counts garbage tokens against the IP and refuses the IP once throttled', async () => {
    for (let i = 0; i < policy.maxAttempts * 10; i += 1) {
      expect((await post('garbage', 'x')).status).toBeGreaterThanOrEqual(400);
    }

    const blocked = await post(await issue(), 'right');

    expect(blocked.status).toBe(429);
  });

  it('does not throttle other accounts before the coarse per-IP limit when tokens are rejected', async () => {
    for (let i = 0; i < policy.maxAttempts + 2; i += 1) {
      expect((await post('garbage', 'x')).status).toBeLessThan(429);
    }

    const bob = await post(await issue('bob@example.com', 'sub-bob'), 'right');

    expect(bob.status).toBe(201);
  });

  it('rejects tokens without a token id', async () => {
    const issued = await issue();
    const [encoded] = issued.split('.');
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    delete payload.jti;
    const stripped = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const sign = Reflect.get(tokens as object, 'sign').bind(tokens) as (value: string) => Promise<string>;

    const response = await post(`${stripped}.${await sign(stripped)}`, 'right');

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('INVALID_LINK_TOKEN');
  });
});
