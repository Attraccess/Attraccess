import type { AuthenticatedSessionUser, UserAccount } from '@attraccess/application-models';
import { Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { ClusterService } from '../../cluster/cluster.service';
import { FixedWindowCounterStore } from '../../common/rate-limiting/fixed-window-counter';
import { SettingsService } from '../../settings/settings.service';
import {
  recordAccountFailure as recordAccountFailureImplementation,
  recordFailure as recordFailureImplementation,
  recordIpFailure as recordIpFailureImplementation,
} from './brute-force-failure';
import { ACCOUNT_LOCKOUT_STORE, type AccountLockoutStore } from './account-lockout.port';
import { AccountLockedException, TooManyAuthAttemptsException } from './exceptions';
import {
  type CounterEntry,
  type RateLimitScope,
  MAX_COUNTER_ENTRIES,
  isStale,
  isUnlockable,
  ipKey,
  ipCoarseKey,
} from './brute-force-policy';

export const ACCOUNT_UNLOCKED_MESSAGE = 'auth.account-unlocked';

/** The account an administrator unlocks, with every name it can sign in with. */
interface UnlockedAccount {
  userId: number;
  loginNames: string[];
}

@Injectable()
export class BruteForceProtectionService implements OnModuleInit {
  private readonly ipCounters = new FixedWindowCounterStore<string, CounterEntry>(MAX_COUNTER_ENTRIES);
  private readonly ipCoarseCounters = new FixedWindowCounterStore<string, CounterEntry>(MAX_COUNTER_ENTRIES);
  private readonly accountCounters = new FixedWindowCounterStore<number, CounterEntry>(MAX_COUNTER_ENTRIES);
  private readonly accountAttempts = new Map<number, Promise<void>>();
  private readonly nowFn: () => number = () => Date.now();

  constructor(
    @Inject(ACCOUNT_LOCKOUT_STORE)
    private readonly lockoutStore: AccountLockoutStore,
    private readonly settingsService: SettingsService,
    private readonly cluster: ClusterService,
  ) {}

  onModuleInit(): void {
    // The counters are per instance: an unlock on one instance has to reach the one that counted the failures.
    if (!this.cluster.enabled) return;
    this.cluster.bus.on(ACCOUNT_UNLOCKED_MESSAGE, (account) => this.forgetFailures(account as UnlockedAccount));
  }

  async assertIpAllowed(scope: RateLimitScope, ip: string, username: string | null = null): Promise<void> {
    const coarseEntry = this.ipCoarseCounters.get(ipCoarseKey(scope, ip));
    if (coarseEntry) {
      const remaining = this.remainingLockoutSeconds(coarseEntry);
      if (remaining > 0) {
        throw new TooManyAuthAttemptsException(remaining);
      }
    }

    const entry = this.ipCounters.get(ipKey(scope, ip, username));
    if (!entry) return;
    const remaining = this.remainingLockoutSeconds(entry);
    if (remaining > 0) {
      throw new TooManyAuthAttemptsException(remaining);
    }
  }

  async assertAccountAllowed(user: Pick<AuthenticatedSessionUser, 'id' | 'lockedUntil'>): Promise<void> {
    const entry = this.accountCounters.get(user.id);
    if (entry) {
      const remaining = this.remainingLockoutSeconds(entry);
      if (remaining > 0) throw new AccountLockedException(remaining);
    }
    if (!user?.lockedUntil) {
      return;
    }
    const now = this.nowFn();
    const lockMs = new Date(user.lockedUntil).getTime();
    if (lockMs > now) {
      const retryAfter = Math.ceil((lockMs - now) / 1000);
      throw new AccountLockedException(retryAfter);
    }
  }

  /** Serialize admission, authentication and failure recording for one account. */
  async runAccountAttempt<T>(userId: number | null, attempt: () => Promise<T>): Promise<T> {
    if (userId == null) return attempt();
    const previous = this.accountAttempts.get(userId) ?? Promise.resolve();
    let release: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.accountAttempts.set(userId, current);
    await previous;
    try {
      return await attempt();
    } finally {
      release();
      if (this.accountAttempts.get(userId) === current) this.accountAttempts.delete(userId);
    }
  }

  async recordFailure(
    scope: RateLimitScope,
    ip: string,
    userId: number | null,
    username: string | null = null,
  ): Promise<void> {
    return recordFailureImplementation(this.failureContext(), scope, ip, userId, username);
  }

  /** Counts a failed password check toward the account's lockout only; the IP counters are the caller's business. */
  async recordAccountFailure(userId: number): Promise<void> {
    return recordAccountFailureImplementation(this.failureContext(), userId);
  }

  /**
   * Records a failure that names no account, e.g. a forged or spent token. Only the coarse per-IP counter moves, so
   * other accounts behind the same IP keep their own maxAttempts budget.
   */
  async recordIpFailure(scope: RateLimitScope, ip: string): Promise<void> {
    return recordIpFailureImplementation(this.failureContext(), scope, ip);
  }

  private failureContext() {
    return {
      settingsService: this.settingsService,
      nowFn: this.nowFn,
      evictStale: this.evictStale.bind(this),
      upsertCounter: this.upsertCounter.bind(this),
      ipCounters: this.ipCounters,
      ipCoarseCounters: this.ipCoarseCounters,
      accountCounters: this.accountCounters,
      lockoutStore: this.lockoutStore,
    };
  }

  async recordSuccess(
    scope: RateLimitScope,
    ip: string,
    userId: number | null,
    username: string | null = null,
  ): Promise<void> {
    this.ipCounters.delete(ipKey(scope, ip, username));
    if (userId == null) {
      return;
    }
    this.accountCounters.delete(userId);
    await this.lockoutStore.clearLockout(userId);
  }

  /** When the account's lock ends, or null when it is not locked. */
  lockedUntil(user: Pick<AuthenticatedSessionUser, 'id' | 'lockedUntil'>): Date | null {
    const until = Math.max(
      this.accountCounters.get(user.id)?.lockoutUntil ?? 0,
      user.lockedUntil ? new Date(user.lockedUntil).getTime() : 0,
    );
    return until > this.nowFn() ? new Date(until) : null;
  }

  /**
   * An administrator lifts the lock: the account's own, and the block of its login names at the addresses the wrong
   * passwords came from, on every API instance. The coarse per-address limit stays.
   */
  async unlockAccount(user: Pick<UserAccount, 'id' | 'username' | 'email'>): Promise<void> {
    const account: UnlockedAccount = { userId: user.id, loginNames: [user.username, user.email] };
    await this.lockoutStore.clearLockout(user.id);
    this.forgetFailures(account);
    if (this.cluster.enabled) await this.cluster.bus.broadcast(ACCOUNT_UNLOCKED_MESSAGE, account);
  }

  private forgetFailures({ userId, loginNames }: UnlockedAccount): void {
    this.accountCounters.delete(userId);
    const names = new Set(loginNames.map((name) => name.toLowerCase()));
    this.ipCounters.evict((entry) => isUnlockable(entry, names));
  }

  private upsertCounter<K>(
    store: FixedWindowCounterStore<K, CounterEntry>,
    key: K,
    now: number,
    windowMs: number,
  ): CounterEntry {
    const existing = store.get(key);
    if (!existing) {
      const entry: CounterEntry = { count: 1, firstAt: now, lockoutUntil: 0, lockoutCount: 0 };
      store.set(key, entry);
      return entry;
    }
    // An attempt that began before the block and failed during it: it must not count toward the next, longer block.
    if (existing.lockoutUntil > now) return existing;
    if (now - existing.firstAt > windowMs) {
      existing.count = 1;
      existing.firstAt = now;
      existing.lockoutUntil = 0;
      return existing;
    }
    existing.count += 1;
    return existing;
  }

  private remainingLockoutSeconds(entry: CounterEntry): number {
    const now = this.nowFn();
    if (entry.lockoutUntil <= now) {
      return 0;
    }
    return Math.ceil((entry.lockoutUntil - now) / 1000);
  }

  private evictStale(now: number, windowMs: number): void {
    this.ipCounters.evict((entry) => isStale(entry, now, windowMs));
    this.ipCoarseCounters.evict((entry) => isStale(entry, now, windowMs));
    this.accountCounters.evict((entry) => isStale(entry, now, windowMs));
  }
}
