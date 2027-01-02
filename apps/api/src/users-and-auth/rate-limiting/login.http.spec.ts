import { Controller, HttpCode, Module, Post, UnauthorizedException, UseGuards } from '@nestjs/common';
import { PassportModule } from '@nestjs/passport';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { ClusterService } from '../../cluster/cluster.service';
import { SettingsService } from '../../settings/settings.service';
import { AuthService } from '../auth/auth.service';
import { TwoFactorService } from '../auth/two-factor.service';
import { LocalStrategy } from '../strategies/local.strategy';
import { UsersService } from '../users/users.service';
import { AuthAuditLogger } from './auth-audit.logger';
import { BruteForceProtectionService } from './brute-force.service';
import { LoginRateLimitGuard } from './login.rate-limit.guard';

const MAX_ATTEMPTS = 3;
const PATH = '/auth/session/local';
const GOOD = { username: 'alice', password: 'right' };
const alice = { id: 7, username: 'alice', lockedUntil: null };

@Controller('auth')
class SessionController {
  @Post('session/local')
  @HttpCode(200)
  @UseGuards(LoginRateLimitGuard)
  create() {
    return { ok: true };
  }
}

const users = { findByLoginIdentifier: jest.fn() };
const auth = { getUserByLoginIdentifierAndAuthenticationDetails: jest.fn() };
const twoFactor = { assertTwoFactorForLogin: jest.fn() };
const audit = { log: jest.fn() };

@Module({
  imports: [PassportModule],
  controllers: [SessionController],
  providers: [
    LoginRateLimitGuard,
    LocalStrategy,
    { provide: UsersService, useValue: users },
    { provide: AuthService, useValue: auth },
    { provide: TwoFactorService, useValue: twoFactor },
    { provide: AuthAuditLogger, useValue: audit },
    {
      provide: BruteForceProtectionService,
      useFactory: () =>
        new BruteForceProtectionService(
          { recordFailureStreak: jest.fn(), lockAccount: jest.fn(), clearLockout: jest.fn() },
          {
            getRateLimitPolicy: async () => ({
              maxAttempts: MAX_ATTEMPTS,
              windowSeconds: 900,
              lockoutDurationSeconds: 900,
              exponentialBackoff: false,
              backoffMultiplier: 2,
            }),
          } as SettingsService,
          ClusterService.local(),
        ),
    },
  ],
})
class LoginModule {}

/** The sign-in guard over HTTP with the real Passport strategy and the real counters. */
describe('password sign-in (HTTP)', () => {
  let app: NestExpressApplication;

  beforeEach(async () => {
    jest.resetAllMocks();
    users.findByLoginIdentifier.mockImplementation(async (name: string) => (name === 'alice' ? alice : null));
    auth.getUserByLoginIdentifierAndAuthenticationDetails.mockImplementation(async (name, { details }) =>
      name === 'alice' && details.password === 'right' ? alice : null,
    );
    const moduleRef = await Test.createTestingModule({ imports: [LoginModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>({ logger: false });
    app.set('trust proxy', 1);
    await app.listen(0, '127.0.0.1');
  });

  afterEach(() => app.close());

  /** Every call comes from an address of its own unless one is given, so only the account limit can apply. */
  let nextAddress = 1;
  const signIn = (body: object, { query = {}, ip = `203.0.113.${nextAddress++}` } = {}) =>
    request(app.getHttpServer()).post(PATH).query(query).set('X-Forwarded-For', ip).send(body);

  const lockAlice = async () => {
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      expect((await signIn({ username: 'alice', password: 'wrong' })).status).toBe(401);
    }
    expect((await signIn(GOOD)).status).toBe(423);
    auth.getUserByLoginIdentifierAndAuthenticationDetails.mockClear();
  };

  it('signs in with credentials from the body', async () => {
    expect((await signIn(GOOD)).status).toBe(200);
  });

  it.each([
    ['both in the query', {}, GOOD],
    ['both in the body and the query', GOOD, GOOD],
    ['the username in the query', { password: 'right' }, { username: 'alice' }],
    ['the password in the query', { username: 'alice' }, { password: 'right' }],
    ['an empty query value', GOOD, { username: '' }],
  ])('reads credentials from the body only: %s', async (_case, body, query) => {
    expect((await signIn(body, { query })).status).toBe(400);
    expect(auth.getUserByLoginIdentifierAndAuthenticationDetails).not.toHaveBeenCalled();
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ type: 'login', outcome: 'invalid_input' }));

    await lockAlice();
    expect((await signIn(body, { query })).status).toBe(400);
    expect(auth.getUserByLoginIdentifierAndAuthenticationDetails).not.toHaveBeenCalled();
  });

  it.each(
    ['username', 'password', 'twoFactorCode', 'recoveryCode'].flatMap((field) =>
      [123456, 0, false, ['a'], { a: 'b' }].map((value) => [field, value] as const),
    ),
  )('answers 400 when %s is %j, without counting it', async (field, value) => {
    for (let i = 0; i <= MAX_ATTEMPTS; i += 1) {
      expect((await signIn({ ...GOOD, [field]: value }, { ip: '198.51.100.1' })).status).toBe(400);
    }
    expect(users.findByLoginIdentifier).not.toHaveBeenCalled();
    expect(auth.getUserByLoginIdentifierAndAuthenticationDetails).not.toHaveBeenCalled();
    expect((await signIn(GOOD, { ip: '198.51.100.1' })).status).toBe(200);
  });

  it('checks the limit of the address before the input', async () => {
    const ip = '198.51.100.3';
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) await signIn({ password: 'wrong' }, { ip });
    expect((await signIn({ username: 1, password: 'wrong' }, { ip })).status).toBe(429);
  });

  it.each([{}, { username: 'alice' }, { username: null, password: 'right' }, { username: '', password: '' }])(
    'keeps answering 401 for missing credentials: %j',
    async (body) => {
      expect((await signIn(body)).status).toBe(401);
    },
  );

  it('accepts null for the optional two-factor fields', async () => {
    expect((await signIn({ ...GOOD, twoFactorCode: null, recoveryCode: null })).status).toBe(200);
  });

  it('ends a sign-in whose account look-up failed, also for a locked account', async () => {
    await lockAlice();
    users.findByLoginIdentifier.mockRejectedValueOnce(new Error('Connection terminated unexpectedly'));
    expect((await signIn(GOOD)).status).toBe(500);
    expect(auth.getUserByLoginIdentifierAndAuthenticationDetails).not.toHaveBeenCalled();
    expect((await signIn(GOOD)).status).toBe(423);
  });

  it('does not count server errors toward the lockout', async () => {
    twoFactor.assertTwoFactorForLogin.mockRejectedValue(new Error('Connection terminated unexpectedly'));
    for (let i = 0; i <= MAX_ATTEMPTS; i += 1) {
      expect((await signIn(GOOD, { ip: '198.51.100.2' })).status).toBe(500);
    }
    twoFactor.assertTwoFactorForLogin.mockResolvedValue(undefined);
    expect((await signIn(GOOD, { ip: '198.51.100.2' })).status).toBe(200);
  });

  it('still locks the account after wrong two-factor codes', async () => {
    twoFactor.assertTwoFactorForLogin.mockRejectedValue(new UnauthorizedException('TwoFactorInvalidCode'));
    for (let i = 0; i < MAX_ATTEMPTS; i += 1) {
      expect((await signIn({ ...GOOD, twoFactorCode: '000000' })).status).toBe(401);
    }
    expect((await signIn(GOOD)).status).toBe(423);
  });

  it('counts IPv6 addresses per /64 network and logs the full address', async () => {
    const attempt = (ip: string) => signIn({ username: 'nobody', password: 'wrong' }, { ip });
    for (let i = 1; i <= MAX_ATTEMPTS; i += 1) expect((await attempt(`2001:db8:0:1::${i}`)).status).toBe(401);

    expect((await attempt('2001:db8:0:1:ffff::9')).status).toBe(429);
    expect((await attempt('2001:db8:0:2::1')).status).toBe(401);
    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({ outcome: 'rate_limited', ip: '2001:db8:0:1:ffff::9' }),
    );
  });
});
