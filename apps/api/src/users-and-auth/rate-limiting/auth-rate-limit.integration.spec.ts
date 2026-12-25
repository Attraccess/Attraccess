import { ClusterService } from '../../cluster/cluster.service';
import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Module,
  Post,
  ServiceUnavailableException,
  UnauthorizedException,
  UseInterceptors,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { NestExpressApplication } from '@nestjs/platform-express';
import { Reflector } from '@nestjs/core';
import request from 'supertest';
import { BruteForceProtectionService } from './brute-force.service';
import { AuthAuditLogger } from './auth-audit.logger';
import { AuthRateLimitInterceptor } from './auth-rate-limit.interceptor';
import { AuthRateLimit } from './rate-limit.decorator';
import { SettingsService } from '../../settings/settings.service';
import { PasswordPolicyViolationException } from '../password-policy/password-policy.errors';
import { mapEmailSendError } from '../users/email-send-error.util';

const mailMissing = (): unknown => {
  try {
    return mapEmailSendError(new Error('SMTP configuration not set'));
  } catch (error) {
    return error;
  }
};

const FAILURES = {
  policy: new PasswordPolicyViolationException([]),
  outage: new ServiceUnavailableException('EmailSendFailed'),
  internal: new Error('Connection terminated unexpectedly'),
  mailMissing: mailMissing(),
  wrongToken: new ForbiddenException('Invalid token'),
  malformed: new BadRequestException('token must be a string'),
  taken: new ConflictException('EmailAlreadyInUse'),
  rejectedByDatabase: Object.assign(new Error('invalid byte sequence for encoding "UTF8"'), { code: '22021' }),
};

@Controller()
@UseInterceptors(AuthRateLimitInterceptor)
class FakeController {
  @Post('register')
  @AuthRateLimit('register')
  register(@Body() body: { fail?: boolean; smtpDown?: boolean; dbBusy?: boolean }) {
    if (body?.dbBusy) {
      throw Object.assign(new Error('canceling statement due to lock timeout'), { code: '55P03' });
    }
    if (body?.smtpDown) {
      throw new ServiceUnavailableException('EmailSendFailed');
    }
    if (body?.fail) {
      throw new UnauthorizedException('boom');
    }
    return { ok: true };
  }

  @Post('reset/:userId')
  @AuthRateLimit('password_reset_complete')
  completeReset(@Body() body: { failure?: keyof typeof FAILURES }) {
    if (body?.failure) throw FAILURES[body.failure];
    return { ok: true };
  }

  @Post('resend')
  @AuthRateLimit('verification_email_resend')
  resend(@Body() body: { fail?: boolean }) {
    if (body?.fail) {
      throw new UnauthorizedException('boom');
    }
    return { ok: true };
  }

  @Post('change-email')
  @AuthRateLimit('unverified_email_change')
  changeEmail(@Body() body: { fail?: boolean }) {
    if (body?.fail) {
      throw new UnauthorizedException('boom');
    }
    return { ok: true };
  }

  @Post('reset-request')
  @AuthRateLimit('password_reset_request')
  requestReset(@Body() body: { fail?: boolean }) {
    if (body?.fail) {
      throw new UnauthorizedException('boom');
    }
    return { ok: true };
  }

  @Post('delete-confirm')
  @AuthRateLimit('delete_account_confirm', { clearFailuresOnSuccess: false })
  confirmDelete(@Body() body: { fail?: boolean }) {
    if (body?.fail) {
      throw new UnauthorizedException('boom');
    }
    return { ok: true };
  }
}

const policy = {
  maxAttempts: 3,
  windowSeconds: 60,
  lockoutDurationSeconds: 120,
  exponentialBackoff: false,
  backoffMultiplier: 2,
};

@Module({
  controllers: [FakeController],
  providers: [
    AuthRateLimitInterceptor,
    Reflector,
    { provide: AuthAuditLogger, useValue: { log: jest.fn() } },
    {
      provide: BruteForceProtectionService,
      useFactory: () =>
        new BruteForceProtectionService(
          { recordFailureStreak: jest.fn(), lockAccount: jest.fn(), clearLockout: jest.fn() },
          { getRateLimitPolicy: async () => policy } as SettingsService,
          ClusterService.local(),
        ),
    },
  ],
})
class FakeModule {}

describe('AuthRateLimitInterceptor (HTTP integration)', () => {
  let app: NestExpressApplication;
  let bruteForce: BruteForceProtectionService;
  let audit: { log: jest.Mock };

  async function init(trustProxy: boolean | number | string): Promise<void> {
    const moduleRef = await Test.createTestingModule({ imports: [FakeModule] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    app.set('trust proxy', trustProxy);
    // Keep one listener alive for the fixture; per-request ephemeral listeners can reuse stale keep-alive sockets.
    await app.listen(0, '127.0.0.1');
    bruteForce = app.get(BruteForceProtectionService);
    audit = app.get(AuthAuditLogger);
  }

  afterEach(async () => {
    await app?.close();
    // The audit mock is module-level; reset it so call assertions and implementations stay per test.
    audit?.log.mockReset();
  });

  const hammerToLockout = async (headers: Record<string, string> = {}) => {
    for (let i = 0; i < policy.maxAttempts; i += 1) {
      const res = await request(app.getHttpServer()).post('/register').set(headers).send({ fail: true });
      expect(res.status).toBe(401);
    }
  };

  describe('without trust proxy (default)', () => {
    beforeEach(() => init(false));

    it('returns 429 with Retry-After after threshold and recovers after recordSuccess', async () => {
      await hammerToLockout();
      const blocked = await request(app.getHttpServer()).post('/register').send({});
      expect(blocked.status).toBe(429);
      expect(blocked.headers['retry-after']).toBeDefined();
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

      await bruteForce.recordSuccess('register', '127.0.0.1', null);
      const after = await request(app.getHttpServer()).post('/register').send({});
      expect(after.status).toBe(201);
    });

    it('does not clear failures after a successful deletion confirmation replay', async () => {
      for (let i = 0; i < policy.maxAttempts - 1; i += 1) {
        const res = await request(app.getHttpServer()).post('/delete-confirm').send({ fail: true });
        expect(res.status).toBe(401);
      }

      const success = await request(app.getHttpServer()).post('/delete-confirm').send({});
      expect(success.status).toBe(201);

      const finalFailure = await request(app.getHttpServer()).post('/delete-confirm').send({ fail: true });
      expect(finalFailure.status).toBe(401);

      const blocked = await request(app.getHttpServer()).post('/delete-confirm').send({});
      expect(blocked.status).toBe(429);
    });

    it.each([
      ['/resend', '/reset-request'],
      ['/reset-request', '/resend'],
    ])(
      'a lockout on %s leaves %s open (verification email resend and password reset have separate counters)',
      async (locked, open) => {
        for (let i = 0; i < policy.maxAttempts; i += 1) {
          const res = await request(app.getHttpServer()).post(locked).send({ fail: true });
          expect(res.status).toBe(401);
        }
        expect((await request(app.getHttpServer()).post(locked).send({})).status).toBe(429);
        expect((await request(app.getHttpServer()).post(open).send({})).status).toBe(201);
      },
    );

    it('locks out repeated failed unverified email changes without touching sign-up or resend', async () => {
      for (let i = 0; i < policy.maxAttempts; i += 1) {
        expect((await request(app.getHttpServer()).post('/change-email').send({ fail: true })).status).toBe(401);
      }
      const blocked = await request(app.getHttpServer()).post('/change-email').send({});
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      expect((await request(app.getHttpServer()).post('/register').send({})).status).toBe(201);
      expect((await request(app.getHttpServer()).post('/resend').send({})).status).toBe(201);
    });

    it('records resends as identity.verification_email_resent, never as a password reset request', async () => {
      const record = jest.fn().mockResolvedValue({ status: 'recorded' });
      const realLogger = new AuthAuditLogger({ record } as never);
      audit.log.mockImplementation((fields) => realLogger.log(fields));

      expect((await request(app.getHttpServer()).post('/resend').send({})).status).toBe(201);
      expect((await request(app.getHttpServer()).post('/resend').send({ fail: true })).status).toBe(401);

      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'identity.verification_email_resent', outcome: 'succeeded', details: {} }),
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'identity.verification_email_resent',
          outcome: 'failed',
          details: { reason: 'invalid_credentials' },
        }),
      );
      expect(record).not.toHaveBeenCalledWith(expect.objectContaining({ action: 'identity.password_reset_requested' }));
    });

    it('records a verification email outage as a dependency failure', async () => {
      const response = await request(app.getHttpServer()).post('/register').send({ smtpDown: true });

      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({
        statusCode: 503,
        message: 'EmailSendFailed',
      });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'register', outcome: 'dependency_failure' }),
      );
    });

    it('does not count a busy database toward the lockout', async () => {
      for (let i = 0; i < policy.maxAttempts; i += 1) {
        const res = await request(app.getHttpServer()).post('/register').send({ dbBusy: true });
        expect(res.status).toBe(500);
      }

      const after = await request(app.getHttpServer()).post('/register').send({});
      expect(after.status).toBe(201);
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({ type: 'register', outcome: 'dependency_failure' }),
      );
    });

    describe('completing a password reset', () => {
      const complete = (failure?: keyof typeof FAILURES) =>
        request(app.getHttpServer()).post('/reset/7').send({ failure });
      const accountLocked = () => bruteForce.lockedUntil({ id: 7, lockedUntil: null }) !== null;

      it.each([
        ['policy', 400],
        ['outage', 503],
        ['internal', 500],
        ['mailMissing', 400],
      ] as const)('locks nobody after repeated failures of the kind "%s"', async (failure, status) => {
        for (let i = 0; i <= policy.maxAttempts; i += 1) expect((await complete(failure)).status).toBe(status);
        expect(accountLocked()).toBe(false);
        if (failure === 'policy') expect(audit.log).not.toHaveBeenCalled();
        else
          expect(audit.log).toHaveBeenCalledWith(
            expect.objectContaining({ type: 'password_reset_complete', outcome: 'dependency_failure' }),
          );
        expect((await complete()).status).toBe(201);
      });

      it.each([
        ['wrongToken', 403, 'invalid_token'],
        ['malformed', 400, 'invalid_input'],
        ['taken', 409, 'invalid_input'],
        // 500 here only because this app has no PersistenceErrorFilter, which answers 400.
        ['rejectedByDatabase', 500, 'invalid_input'],
      ] as const)('locks after repeated refusals of the kind "%s"', async (failure, status, outcome) => {
        for (let i = 0; i < policy.maxAttempts; i += 1) expect((await complete(failure)).status).toBe(status);
        expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ outcome }));
        expect(accountLocked()).toBe(true);
        expect((await complete()).status).toBe(429);
      });
    });

    it('ignores spoofed X-Forwarded-For: distinct fake client IPs share the proxy socket bucket', async () => {
      await hammerToLockout({ 'X-Forwarded-For': '203.0.113.1' });

      const spoofedDifferentClient = await request(app.getHttpServer())
        .post('/register')
        .set('X-Forwarded-For', '203.0.113.99')
        .send({});

      expect(spoofedDifferentClient.status).toBe(429);
    });
  });

  describe('with trust proxy = 1 (single reverse proxy)', () => {
    beforeEach(() => init(1));

    it('buckets by the real client IP from X-Forwarded-For', async () => {
      const clientA = '203.0.113.1';
      const clientB = '203.0.113.2';

      await hammerToLockout({ 'X-Forwarded-For': clientA });

      const blockedA = await request(app.getHttpServer()).post('/register').set('X-Forwarded-For', clientA).send({});
      expect(blockedA.status).toBe(429);
      expect(blockedA.headers['retry-after']).toBeDefined();

      const allowedB = await request(app.getHttpServer()).post('/register').set('X-Forwarded-For', clientB).send({});
      expect(allowedB.status).toBe(201);
    });
  });

  describe('with trust proxy = 2 (CDN in front of reverse proxy)', () => {
    beforeEach(() => init(2));

    it('buckets by the leftmost client across two trusted hops', async () => {
      const proxy = '198.51.100.7';
      const clientA = '203.0.113.1';
      const clientB = '203.0.113.2';

      await hammerToLockout({ 'X-Forwarded-For': `${clientA}, ${proxy}` });

      const blockedA = await request(app.getHttpServer())
        .post('/register')
        .set('X-Forwarded-For', `${clientA}, ${proxy}`)
        .send({});
      expect(blockedA.status).toBe(429);

      const allowedB = await request(app.getHttpServer())
        .post('/register')
        .set('X-Forwarded-For', `${clientB}, ${proxy}`)
        .send({});
      expect(allowedB.status).toBe(201);
    });
  });
});
