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

/** A standard error code: `ECONNREFUSED`, `ERR_JWT_EXPIRED`, `invalid_client`. Anything else is not passed on. */
const ERROR_CODE = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
/** The resyncer's own messages: a status code and at most an OAuth error code. */
const RESYNCER_MESSAGE = /^(Token|Userinfo) endpoint returned HTTP \d{3}(?: \(([A-Za-z0-9_.-]{1,64})\))?$/;

/**
 * The code of a failed re-sync for an alert: the HTTP status and axios/network error code, or the status and OAuth
 * error code of the resyncer's own message (`Token endpoint returned HTTP 401 (invalid_client)`). Never an error
 * message: those can carry URLs or IdP text, so any other error is reported by its name only.
 */
export function resyncErrorCode(error: unknown): string | undefined {
  if (!error) return undefined;
  const rawCode = (error as { code?: unknown }).code;
  const code = typeof rawCode === 'string' && ERROR_CODE.test(rawCode) ? rawCode : undefined;
  const status = (error as { response?: { status?: unknown } }).response?.status;
  if (typeof status === 'number') return `HTTP ${status}${code ? ` (${code})` : ''}`;
  if (code) return code;
  if (!(error instanceof Error)) return undefined;
  const own = RESYNCER_MESSAGE.exec(error.message);
  if (own) return error.message;
  return ERROR_CODE.test(error.name) ? error.name : 'Error';
}
