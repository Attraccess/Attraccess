import { ClusterService } from '../../cluster/cluster.service';
import { Test } from '@nestjs/testing';
import { BruteForceProtectionService } from './brute-force.service';
import { ACCOUNT_LOCKOUT_STORE, type AccountLockoutStore } from './account-lockout.port';
import { SettingsService } from '../../settings/settings.service';
import { TooManyAuthAttemptsException, AccountLockedException } from './exceptions';

describe('BruteForceProtectionService', () => {
  let service: BruteForceProtectionService;
  let lockout: jest.Mocked<AccountLockoutStore>;
  let settings: { getRateLimitPolicy: jest.Mock };

  beforeEach(async () => {
    lockout = {
      recordFailureStreak: jest.fn().mockResolvedValue(undefined),
      lockAccount: jest.fn().mockResolvedValue(undefined),
      clearLockout: jest.fn().mockResolvedValue(undefined),
    };
    settings = {
      getRateLimitPolicy: jest.fn().mockResolvedValue({
        maxAttempts: 3,
        windowSeconds: 60,
        lockoutDurationSeconds: 120,
        exponentialBackoff: false,
        backoffMultiplier: 2,
      }),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        BruteForceProtectionService,
        { provide: ClusterService, useValue: ClusterService.local() },
        { provide: ACCOUNT_LOCKOUT_STORE, useValue: lockout },
        { provide: SettingsService, useValue: settings },
      ],
    }).compile();
    service = moduleRef.get(BruteForceProtectionService);
  });

  describe('IP throttling', () => {
    it('allows attempts under the threshold', async () => {
      await expect(service.assertIpAllowed('login', '1.2.3.4')).resolves.toBeUndefined();
      await service.recordFailure('login', '1.2.3.4', null);
      await service.recordFailure('login', '1.2.3.4', null);
      await expect(service.assertIpAllowed('login', '1.2.3.4')).resolves.toBeUndefined();
    });

    it('throws TooManyAuthAttempts after threshold is exceeded', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '1.2.3.4', null);
      }
      await expect(service.assertIpAllowed('login', '1.2.3.4')).rejects.toBeInstanceOf(TooManyAuthAttemptsException);
    });

    it('resets after recordSuccess', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '1.2.3.4', null);
      }
      await service.recordSuccess('login', '1.2.3.4', null);
      await expect(service.assertIpAllowed('login', '1.2.3.4')).resolves.toBeUndefined();
    });

    it('uses separate counters per scope', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '5.5.5.5', null);
      }
      await expect(service.assertIpAllowed('login', '5.5.5.5')).rejects.toBeInstanceOf(TooManyAuthAttemptsException);
      await expect(service.assertIpAllowed('register', '5.5.5.5')).resolves.toBeUndefined();
    });

    it('keeps verification email resend and password reset counters isolated in both directions', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('verification_email_resend', '6.6.6.6', null);
      }
      await expect(service.assertIpAllowed('verification_email_resend', '6.6.6.6')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('password_reset_request', '6.6.6.6')).resolves.toBeUndefined();

      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('password_reset_request', '7.7.7.7', null);
      }
      await expect(service.assertIpAllowed('password_reset_request', '7.7.7.7')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('verification_email_resend', '7.7.7.7')).resolves.toBeUndefined();
    });

    it('uses separate counters per username — shared NAT IP does not lock out other users', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '10.0.0.1', null, 'attacker');
      }
      await expect(service.assertIpAllowed('login', '10.0.0.1', 'attacker')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('login', '10.0.0.1', 'admin')).resolves.toBeUndefined();
      await expect(service.assertIpAllowed('login', '10.0.0.1', null)).resolves.toBeUndefined();
    });

    it('locks out IP after username spraying exceeds coarse threshold (maxAttempts * 10)', async () => {
      // Attacker rotates 30 usernames (3 attempts each = 30 total failures, hitting 3*10 coarse threshold)
      for (let i = 0; i < 30; i += 1) {
        await service.recordFailure('login', '10.0.0.2', null, `user${i}`);
      }
      await expect(service.assertIpAllowed('login', '10.0.0.2', 'victim')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
    });

    it('per-username isolation preserved below coarse threshold', async () => {
      // 9 failures spread across 3 usernames — each fine-locked but coarse not yet hit (9 < 30)
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '10.0.0.3', null, `userA`);
        await service.recordFailure('login', '10.0.0.3', null, `userB`);
        await service.recordFailure('login', '10.0.0.3', null, `userC`);
      }
      await expect(service.assertIpAllowed('login', '10.0.0.3', 'userA')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('login', '10.0.0.3', 'innocent')).resolves.toBeUndefined();
    });
  });

  describe('account lockout', () => {
    it('allows other accounts while an attempt is pending and releases queued attempts after a failure', async () => {
      let rejectAttempt: (error: Error) => void;
      const pending = service.runAccountAttempt(
        7,
        () =>
          new Promise<void>((_resolve, reject) => {
            rejectAttempt = reject;
          }),
      );
      await expect(service.runAccountAttempt(8, async () => 'other account')).resolves.toBe('other account');
      const next = service.runAccountAttempt(7, async () => 'next attempt');
      const error = new Error('invalid credentials');
      rejectAttempt(error);
      await expect(pending).rejects.toBe(error);
      await expect(next).resolves.toBe('next attempt');
    });

    it('persists lockedUntil after threshold', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '1.1.1.1', 42);
      }
      expect(lockout.lockAccount).toHaveBeenCalledWith(42, expect.any(Date));
      expect(lockout.recordFailureStreak).toHaveBeenCalledTimes(2);
    });

    it('counts recordAccountFailure on the same account counter as sign-in failures', async () => {
      await service.recordFailure('login', '1.1.1.1', 42);
      await service.recordAccountFailure(42);
      expect(lockout.lockAccount).not.toHaveBeenCalled();
      await service.recordAccountFailure(42);
      expect(lockout.lockAccount).toHaveBeenCalledWith(42, expect.any(Date));
      await expect(service.assertAccountAllowed({ id: 42, lockedUntil: null })).rejects.toBeInstanceOf(
        AccountLockedException,
      );
    });

    it('rejects when assertAccountAllowed sees future lockedUntil', async () => {
      const future = new Date(Date.now() + 60_000);
      await expect(service.assertAccountAllowed({ id: 1, lockedUntil: future })).rejects.toBeInstanceOf(
        AccountLockedException,
      );
    });

    it('passes when lockedUntil is in the past', async () => {
      const past = new Date(Date.now() - 60_000);
      await expect(service.assertAccountAllowed({ id: 1, lockedUntil: past })).resolves.toBeUndefined();
    });

    it('reports the end of the lock, whoever recorded it, and null for an unlocked account', async () => {
      expect(service.lockedUntil({ id: 7, lockedUntil: null })).toBeNull();
      expect(service.lockedUntil({ id: 7, lockedUntil: new Date(Date.now() - 1) })).toBeNull();
      const stored = new Date(Date.now() + 60_000);
      expect(service.lockedUntil({ id: 7, lockedUntil: stored })).toEqual(stored);
      for (let i = 0; i < 3; i += 1) await service.recordFailure('login', '1.1.1.1', 7, 'jan');
      expect(service.lockedUntil({ id: 7, lockedUntil: null })?.getTime()).toBeGreaterThan(Date.now() + 100_000);
    });
  });

  describe('unlock by an administrator', () => {
    const jan = { id: 7, username: 'Jan', email: 'jan@example.com' };
    const fail = async (target: BruteForceProtectionService, times = 3) => {
      for (let i = 0; i < times; i += 1) {
        await target.recordFailure('login', '10.0.0.1', 7, 'jan');
        await target.recordFailure('login', '10.0.0.1', 7, 'JAN@example.com');
        await target.recordFailure('sso_link_account', 'fe80::1', 7, 'jan@example.com');
      }
    };
    const expectFree = async (target: BruteForceProtectionService) => {
      await expect(target.assertIpAllowed('login', '10.0.0.1', 'jan')).resolves.toBeUndefined();
      await expect(target.assertIpAllowed('login', '10.0.0.1', 'JAN@example.com')).resolves.toBeUndefined();
      await expect(target.assertIpAllowed('sso_link_account', 'fe80::1', 'jan@example.com')).resolves.toBeUndefined();
      await expect(target.assertAccountAllowed({ id: 7, lockedUntil: null })).resolves.toBeUndefined();
    };

    it('lifts the account lock and the block of its login names, however they were typed', async () => {
      await fail(service);
      await expect(service.assertIpAllowed('login', '10.0.0.1', 'jan')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await service.unlockAccount(jan);
      expect(lockout.clearLockout).toHaveBeenCalledWith(7);
      await expectFree(service);
    });

    it('locks again after as many wrong passwords as before', async () => {
      await fail(service);
      await service.unlockAccount(jan);
      for (let i = 0; i < 3; i += 1) await service.recordFailure('login', '10.0.0.1', 7, 'jan');
      await expect(service.assertAccountAllowed({ id: 7, lockedUntil: null })).rejects.toBeInstanceOf(
        AccountLockedException,
      );
      await expect(service.assertIpAllowed('login', '10.0.0.1', 'jan')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
    });

    it('leaves other accounts, other kinds of attempts and the limit per address alone', async () => {
      for (let i = 0; i < 3; i += 1) {
        await service.recordFailure('login', '10.0.0.1', 8, 'other:jan');
        await service.recordFailure('sso_provisioning', '10.0.0.1', null, 'jan');
      }
      for (let i = 0; i < 30; i += 1) await service.recordFailure('login', '10.0.0.9', 7, 'jan');
      await service.unlockAccount(jan);
      for (const blocked of [
        service.assertIpAllowed('login', '10.0.0.1', 'other:jan'),
        service.assertIpAllowed('sso_provisioning', '10.0.0.1', 'jan'),
        service.assertIpAllowed('login', '10.0.0.9', 'jan'),
      ])
        await expect(blocked).rejects.toBeInstanceOf(TooManyAuthAttemptsException);
      await expect(service.assertAccountAllowed({ id: 8, lockedUntil: null })).rejects.toBeInstanceOf(
        AccountLockedException,
      );
    });

    it('also reaches the API instance that counted the failures', async () => {
      const handlers: ((payload: unknown) => void)[] = [];
      const instance = () => {
        let own: ((payload: unknown) => void) | undefined;
        const bus = {
          on: (_type: string, handler: (payload: unknown) => void) => handlers.push((own = handler)),
          // As over Valkey: every instance but the sender, and only what survives JSON.
          broadcast: async (_type: string, payload: unknown) => {
            for (const handler of handlers) if (handler !== own) handler(JSON.parse(JSON.stringify(payload)));
          },
        };
        const created = new BruteForceProtectionService(lockout, settings as never, { enabled: true, bus } as never);
        created.onModuleInit();
        return created;
      };
      const [first, second] = [instance(), instance()];
      await fail(first);
      await second.unlockAccount(jan);
      await expectFree(first);
    });
  });

  describe('eviction', () => {
    it('drops stale entries on the next recordFailure call', async () => {
      const originalNow = Date.now;
      let clock = 0;
      const setNow = (value: number) => {
        clock = value;
      };
      jest.spyOn(Date, 'now').mockImplementation(() => clock);
      try {
        setNow(1000);
        await service.recordFailure('login', '8.8.8.8', null);
        setNow(1000 + 70 * 1000);
        await service.recordFailure('login', '9.9.9.9', null);
        const internalIp = (service as unknown as { ipCounters: Map<string, unknown> }).ipCounters;
        expect(internalIp.has('login:8.8.8.8:')).toBe(false);
        expect(internalIp.has('login:9.9.9.9:')).toBe(true);
      } finally {
        (Date.now as unknown as { mockRestore?: () => void }).mockRestore?.();
        Date.now = originalNow;
      }
    });
  });

  describe('IPv6 addresses', () => {
    it('share one limit per /64 network, for the login name and across names', async () => {
      for (let i = 0; i < 3; i += 1) await service.recordFailure('login', `2001:db8:0:1::${i}`, null, 'alice');
      await expect(service.assertIpAllowed('login', '2001:db8:0:1:a:b:c:d', 'alice')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('login', '2001:db8:0:2::1', 'alice')).resolves.toBeUndefined();

      for (let i = 0; i < 30; i += 1) await service.recordFailure('login', `2001:db8:0:3::${i}`, null, `user${i}`);
      await expect(service.assertIpAllowed('login', '2001:db8:0:3::ff', 'other')).rejects.toBeInstanceOf(
        TooManyAuthAttemptsException,
      );
      await expect(service.assertIpAllowed('login', '2001:db8:0:4::ff', 'other')).resolves.toBeUndefined();
    });
  });

  describe('exponential backoff', () => {
    const WINDOW = 900;
    const DAY = 86_400;
    const usePolicy = (overrides = {}) =>
      settings.getRateLimitPolicy.mockResolvedValue({
        maxAttempts: 2,
        windowSeconds: WINDOW,
        lockoutDurationSeconds: 900,
        exponentialBackoff: true,
        backoffMultiplier: 2,
        ...overrides,
      });

    beforeEach(() => {
      jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'], now: 1_000_000_000 });
      usePolicy();
    });
    afterEach(() => jest.useRealTimers());

    const wait = (seconds: number) => jest.setSystemTime(Date.now() + seconds * 1000);

    /** Each counter: how it takes one failure, and how long it blocks now (0 when it does not). */
    const seconds = (attempt: Promise<void>) =>
      attempt.then(
        () => 0,
        (error: { retryAfterSeconds: number }) => error.retryAfterSeconds,
      );
    const counters = {
      account: {
        perBlock: 2,
        fail: () => service.recordAccountFailure(7),
        blocked: () => seconds(service.assertAccountAllowed({ id: 7, lockedUntil: null })),
      },
      address: {
        perBlock: 2,
        fail: () => service.recordFailure('login', '9.9.9.9', null, 'alice'),
        blocked: () => seconds(service.assertIpAllowed('login', '9.9.9.9', 'alice')),
      },
      'address across names': {
        perBlock: 20,
        fail: () => service.recordIpFailure('login', '9.9.9.9'),
        blocked: () => seconds(service.assertIpAllowed('login', '9.9.9.9')),
      },
    };

    describe.each(Object.keys(counters) as (keyof typeof counters)[])('of the %s counter', (name) => {
      const { perBlock, fail, blocked } = counters[name];
      /** Fails until blocked, which takes the full number of attempts; returns the length of the block. */
      const block = async () => {
        for (let i = 0; i < perBlock; i += 1) {
          expect(await blocked()).toBe(0);
          await fail();
        }
        return blocked();
      };

      it('makes each further block longer', async () => {
        for (const expected of [900, 1800, 3600]) {
          expect(await block()).toBe(expected);
          wait(expected + 1);
        }
      });

      it('counts attempts that fail during a block toward no further block', async () => {
        for (let i = 0; i < perBlock * 5; i += 1) await fail();
        expect(await blocked()).toBe(900);
        wait(901);
        expect(await block()).toBe(1800);
      });

      it('starts over once a full window passed after the block', async () => {
        await block();
        wait(900);
        expect(await block()).toBe(1800);
        wait(1800 + WINDOW + 1);
        expect(await block()).toBe(900);
      });

      it('stays at the lockout duration when switched off', async () => {
        usePolicy({ exponentialBackoff: false });
        for (let i = 0; i < 3; i += 1) {
          expect(await block()).toBe(900);
          wait(901);
        }
      });

      it('stops growing at 24 hours, or at a longer lockout duration', async () => {
        usePolicy({ backoffMultiplier: 10 });
        for (const expected of [900, 9000, DAY, DAY]) {
          expect(await block()).toBe(expected);
          wait(expected + 1);
        }
        usePolicy({ lockoutDurationSeconds: 2 * DAY });
        expect(await block()).toBe(2 * DAY);
      });
    });

    it('starts over after a successful sign-in and after an unlock', async () => {
      const lock = async () => {
        await service.recordAccountFailure(7);
        await service.recordAccountFailure(7);
        return counters.account.blocked();
      };
      expect(await lock()).toBe(900);
      wait(901);
      await service.recordSuccess('login', '9.9.9.9', 7);
      expect(await lock()).toBe(900);
      await service.unlockAccount({ id: 7, username: 'jan', email: 'jan@example.com' });
      expect(await lock()).toBe(900);
    });
  });
});
