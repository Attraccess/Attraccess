import { WindowCounterEntry } from '../../common/rate-limiting/fixed-window-counter';

export type RateLimitScope =
  | 'login'
  | 'register'
  | 'password_reset_request'
  | 'verification_email_resend'
  | 'unverified_email_change'
  | 'password_reset_complete'
  | 'delete_account_confirm'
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

export function isStale(entry: CounterEntry, now: number, windowMs: number): boolean {
  if (entry.lockoutUntil > now) return false;
  return now - entry.firstAt > windowMs;
}

export function ipKey(scope: RateLimitScope, ip: string, username: string | null = null): string {
  return `${scope}:${ip}:${username ?? ''}`;
}

export function ipCoarseKey(scope: RateLimitScope, ip: string): string {
  return `${scope}:${ip}`;
}

export function computeLockoutMs(
  policy: { lockoutDurationSeconds: number; exponentialBackoff: boolean; backoffMultiplier: number },
  priorLockouts: number,
): number {
  const baseMs = policy.lockoutDurationSeconds * 1000;
  if (!policy.exponentialBackoff || priorLockouts <= 0) {
    return baseMs;
  }
  return Math.floor(baseMs * Math.pow(policy.backoffMultiplier, priorLockouts));
}
