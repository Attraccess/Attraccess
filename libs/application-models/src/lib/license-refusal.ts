/**
 * The stable error codes of a 403 the license causes. The API puts one in `code` (and `message`) of the response body;
 * the frontend translates it. The names differ from the codes for adding a key (`LICENSE_KEY_INVALID` and others).
 */
export enum LicenseRefusalCode {
  /** No license key is stored. */
  KeyNotConfigured = 'LICENSE_KEY_NOT_CONFIGURED',
  /** Keys are stored, but none is valid (invalid, expired, bad signature or could not be checked). */
  NotValid = 'LICENSE_NOT_VALID',
  /** The license is valid but lacks a required module (see `modules`). */
  ModuleMissing = 'LICENSE_MODULE_MISSING',
  /** The license grants the module (see `modules`), but an administrator switched it off in the settings. */
  ModuleDisabled = 'LICENSE_MODULE_DISABLED',
  /** A usage limit of the license is reached (see `usageLimits`). */
  UsageLimitReached = 'LICENSE_USAGE_LIMIT_REACHED',
}

export const LICENSE_REFUSAL_CODES: readonly LicenseRefusalCode[] = Object.values(LicenseRefusalCode);

/** Whether `code` is one of the {@link LicenseRefusalCode}s. */
export function isLicenseRefusalCode(code: unknown): code is LicenseRefusalCode {
  return typeof code === 'string' && (LICENSE_REFUSAL_CODES as readonly string[]).includes(code);
}

/** The body of a 403 the license causes. Never carries a key, a key id, the verifier's reason or a numeric limit. */
export interface LicenseRefusalBody {
  statusCode: 403;
  error: 'Forbidden';
  code: LicenseRefusalCode;
  message: LicenseRefusalCode;
  /** An English sentence for API and MCP clients. */
  description: string;
  /** The missing modules, for {@link LicenseRefusalCode.ModuleMissing} and `ModuleDisabled`. */
  modules?: string[];
  /** The names of the reached limits (`resources`, `users` or a plugin's), for {@link LicenseRefusalCode.UsageLimitReached}. */
  usageLimits?: string[];
}
