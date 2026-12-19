import type { SessionPermissionSyncOutcome } from './session-permission-sync';

/**
 * The outcome of one session-time SSO permission re-sync attempt (ATT-1164 listens to raise and clear its system
 * alert). `errorCode` is a status or standard error code, never an IdP response.
 */
export class SsoPermissionResyncOutcomeEvent {
  static readonly EVENT_NAME = 'sso.permission-resync.outcome';

  constructor(
    public readonly protocol: string,
    public readonly providerId: number,
    public readonly providerName: string,
    public readonly outcome: Exclude<SessionPermissionSyncOutcome, 'skipped'>,
    public readonly errorCode?: string,
  ) {}
}

/** An SSO provider was deleted. */
export class SsoProviderDeletedEvent {
  static readonly EVENT_NAME = 'sso.provider.deleted';

  constructor(public readonly providerId: number) {}
}

/**
 * The code of a failed re-sync for an alert: the axios/network error code, or the resyncer's own message, which
 * holds only a status code and the OAuth error code (`Token endpoint returned HTTP 401 (invalid_client)`).
 */
export function resyncErrorCode(error: unknown): string | undefined {
  if (!error) return undefined;
  const code = (error as { code?: unknown }).code;
  const status = (error as { response?: { status?: unknown } }).response?.status;
  if (typeof status === 'number') return `HTTP ${status}${typeof code === 'string' ? ` (${code})` : ''}`;
  if (typeof code === 'string') return code;
  return error instanceof Error ? error.message : undefined;
}
