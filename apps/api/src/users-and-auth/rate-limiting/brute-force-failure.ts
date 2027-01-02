import type { BruteForceProtectionService } from './brute-force.service';
import { COARSE_IP_MULTIPLIER, computeLockoutMs, ipCoarseKey, ipKey, type RateLimitScope } from './brute-force-policy';

interface BruteForceProtectionServiceBruteForceFailureContext {
  settingsService: BruteForceProtectionService['settingsService'];
  nowFn: BruteForceProtectionService['nowFn'];
  evictStale: BruteForceProtectionService['evictStale'];
  upsertCounter: BruteForceProtectionService['upsertCounter'];
  ipCounters: BruteForceProtectionService['ipCounters'];
  ipCoarseCounters: BruteForceProtectionService['ipCoarseCounters'];
  accountCounters: BruteForceProtectionService['accountCounters'];
  lockoutStore: BruteForceProtectionService['lockoutStore'];
}
type FailureContext = BruteForceProtectionServiceBruteForceFailureContext;
type Policy = Awaited<ReturnType<FailureContext['settingsService']['getRateLimitPolicy']>>;

function bumpCoarseIpCounter(
  context: FailureContext,
  policy: Policy,
  scope: RateLimitScope,
  ip: string,
  now: number,
  windowMs: number,
): void {
  const coarseEntry = context.upsertCounter(context.ipCoarseCounters, ipCoarseKey(scope, ip), now, windowMs);
  if (coarseEntry.count >= policy.maxAttempts * COARSE_IP_MULTIPLIER) {
    const durationMs = computeLockoutMs(policy, coarseEntry.lockoutCount);
    coarseEntry.lockoutUntil = now + durationMs;
    coarseEntry.lockoutCount += 1;
    coarseEntry.count = 0;
    coarseEntry.firstAt = now;
  }
}

/** A failure that names no account or username: only the coarse per-IP counter (maxAttempts × 10) moves. */
export async function recordIpFailure(context: FailureContext, scope: RateLimitScope, ip: string): Promise<void> {
  const policy = await context.settingsService.getRateLimitPolicy();
  const windowMs = policy.windowSeconds * 1000;
  const now = context.nowFn();
  context.evictStale(now, windowMs);
  bumpCoarseIpCounter(context, policy, scope, ip, now, windowMs);
}

export async function recordFailure(
  context: BruteForceProtectionServiceBruteForceFailureContext,
  scope: RateLimitScope,
  ip: string,
  userId: number | null,
  username: string | null = null,
): Promise<void> {
  const policy = await context.settingsService.getRateLimitPolicy();
  const windowMs = policy.windowSeconds * 1000;
  const now = context.nowFn();

  context.evictStale(now, windowMs);

  const ipEntry = context.upsertCounter(context.ipCounters, ipKey(scope, ip, username), now, windowMs);
  ipEntry.attempt = { scope, loginName: username };
  if (ipEntry.count >= policy.maxAttempts) {
    const durationMs = computeLockoutMs(policy, ipEntry.lockoutCount);
    ipEntry.lockoutUntil = now + durationMs;
    ipEntry.lockoutCount += 1;
    ipEntry.count = 0;
    ipEntry.firstAt = now;
  }

  bumpCoarseIpCounter(context, policy, scope, ip, now, windowMs);

  if (userId == null) {
    return;
  }

  await recordAccountFailureImplementation(context, policy, userId, now, windowMs);
}

/** A failure against one account that must not move the per-IP counters again (the caller counted the IP). */
export async function recordAccountFailure(context: FailureContext, userId: number): Promise<void> {
  const policy = await context.settingsService.getRateLimitPolicy();
  const windowMs = policy.windowSeconds * 1000;
  const now = context.nowFn();
  context.evictStale(now, windowMs);
  await recordAccountFailureImplementation(context, policy, userId, now, windowMs);
}

async function recordAccountFailureImplementation(
  context: FailureContext,
  policy: Policy,
  userId: number,
  now: number,
  windowMs: number,
): Promise<void> {
  const accountEntry = context.upsertCounter(context.accountCounters, userId, now, windowMs);
  if (accountEntry.count >= policy.maxAttempts) {
    const durationMs = computeLockoutMs(policy, accountEntry.lockoutCount);
    const lockedUntil = new Date(now + durationMs);
    accountEntry.lockoutUntil = now + durationMs;
    accountEntry.lockoutCount += 1;
    accountEntry.count = 0;
    accountEntry.firstAt = now;
    await context.lockoutStore.lockAccount(userId, lockedUntil);
    return;
  }

  await context.lockoutStore.recordFailureStreak(userId, {
    failedAttempts: accountEntry.count,
    firstFailedAt: new Date(accountEntry.firstAt),
  });
}
