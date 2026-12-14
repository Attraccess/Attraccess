/**
 * Why the last contact with the license server failed, for the status the frontend translates (`lastError` keeps the
 * English detail):
 * - `unreachable`: no answer at all (DNS, connection refused or reset, TLS).
 * - `timeout`: the server did not answer within the request timeout.
 * - `unauthorized`: the server does not know this instance (HTTP 401); the instance registers again.
 * - `http-error`: the server answered with another error status.
 * - `bad-answer`: the answer was not understood (not JSON, wrong fields, too large, not an event stream).
 * - `rejected-list`: the server sent a key list this instance refused (bad signature, another instance, not newer,
 *   malformed); nothing changed.
 * - `other`: anything else, such as a database error while storing the result.
 */
export const LICENSE_SERVER_ERROR_CODES = [
  'unreachable',
  'timeout',
  'unauthorized',
  'http-error',
  'bad-answer',
  'rejected-list',
  'other',
] as const;
export type LicenseServerErrorCode = (typeof LICENSE_SERVER_ERROR_CODES)[number];

/** A failed contact with the license server, with its {@link LicenseServerErrorCode}. */
export class LicenseServerError extends Error {
  constructor(
    readonly code: LicenseServerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LicenseServerError';
  }
}

/** The license server answered, but not with success. `status` 401: the server does not know this instance. */
export class LicenseServerHttpError extends LicenseServerError {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(status === 401 ? 'unauthorized' : 'http-error', message);
    this.name = 'LicenseServerHttpError';
  }
}

export function isUnknownInstance(error: unknown): boolean {
  return error instanceof LicenseServerHttpError && error.status === 401;
}

/** The code and English message of any error of a sync cycle. */
export function describeLicenseServerError(error: unknown): { code: LicenseServerErrorCode; message: string } {
  if (error instanceof LicenseServerError) return { code: error.code, message: error.message };
  return { code: 'other', message: (error as Error)?.message || 'unknown error' };
}
