import { WindowCounterEntry } from '../../common/rate-limiting/fixed-window-counter';
import { addressBucket } from '../../device-enrollment/client-address';

export type RateLimitScope =
  | 'login'
  | 'register'
  | 'password_reset_request'
  | 'verification_email_resend'
  | 'unverified_email_change'
  | 'password_reset_complete'
  | 'delete_account_confirm'
  | 'link_check'
  | 'sso_link_account'
  | 'sso_provisioning';

export interface CounterEntry extends WindowCounterEntry {
  lockoutUntil: number;
  lockoutCount: number;
  /** Set on the per-IP entries: what was attempted, and with which login name as typed (see `isUnlockable`). */
  attempt?: { scope: RateLimitScope; loginName: string | null };
}

/** The scopes in which wrong passwords for one login name also block that name at the address they came from. */
const LOGIN_NAME_SCOPES: ReadonlySet<RateLimitScope> = new Set(['login', 'sso_link_account']);

/** Whether a per-IP entry blocks one of `loginNames` (lower case), so that an administrator's unlock lifts it. */
export function isUnlockable(entry: CounterEntry, loginNames: ReadonlySet<string>): boolean {
  const { scope, loginName } = entry.attempt ?? {};
  return !!scope && !!loginName && LOGIN_NAME_SCOPES.has(scope) && loginNames.has(loginName.toLowerCase());
}

export const MAX_COUNTER_ENTRIES = 10_000;

// ponytail: coarse per-IP threshold = maxAttempts * 10; prevents username-spray bypass; tune multiplier if needed
export const COARSE_IP_MULTIPLIER = 10;

/** The longest a growing block gets, unless the configured lockout duration is longer. */
const MAX_BACKOFF_MS = 24 * 60 * 60 * 1000;

/** An entry is kept for one window after its block ended, so that the next block still knows of the earlier ones. */
export function isStale(entry: CounterEntry, now: number, windowMs: number): boolean {
  return now - Math.max(entry.firstAt, entry.lockoutUntil) > windowMs;
}

/** Addresses count per bucket: an IPv6 address by its /64 network, an IPv4 address on its own. */
export function ipKey(scope: RateLimitScope, ip: string, username: string | null = null): string {
  return `${scope}:${addressBucket(ip)}:${username ?? ''}`;
}

export function ipCoarseKey(scope: RateLimitScope, ip: string): string {
  return `${scope}:${addressBucket(ip)}`;
}

export function computeLockoutMs(
  policy: { lockoutDurationSeconds: number; exponentialBackoff: boolean; backoffMultiplier: number },
  priorLockouts: number,
): number {
  const baseMs = policy.lockoutDurationSeconds * 1000;
  if (!policy.exponentialBackoff || priorLockouts <= 0) {
    return baseMs;
  }
  const grownMs = Math.floor(baseMs * Math.pow(policy.backoffMultiplier, priorLockouts));
  return Math.min(grownMs, Math.max(baseMs, MAX_BACKOFF_MS));
}
