import { TExists, TFunction } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import {
  isLicenseRefusalCode,
  LicenseRefusalCode,
  NETWORK_RESTRICTED_ERROR_CODE,
} from '@attraccess/application-models';

export interface Props {
  error: ApiError | Error;
  t: TFunction;
  tExists: TExists;
  baseTranslationKey: string;
  fallbackKey?: string;
}

/** The server's error message (NestJS `body.message`), falling back to the transport error message. */
export function getApiErrorMessage(error: ApiError | Error): string {
  return String(((error as ApiError).body as { message?: string | string[] } | undefined)?.message ?? error.message);
}

/**
 * Whether the server refused an uploaded file itself: too large or not a readable image. It does not say which of the
 * two, and only administrators can read the upload limit. A proxy in front may answer 413 with a limit of its own.
 */
export function isFileRefused(error: unknown): boolean {
  const { status, body } = (error ?? {}) as { status?: number; body?: { message?: unknown } };
  return status === 413 || (status === 400 && body?.message === 'FileUploadValidationError');
}

/** A 403 for an action the user's network does not allow (the server's NETWORK_RESTRICTED error code). */
export function isNetworkRestrictedError(error: unknown): boolean {
  const body = (error as ApiError | undefined)?.body as { code?: string; message?: unknown } | undefined;
  return body?.code === NETWORK_RESTRICTED_ERROR_CODE || body?.message === NETWORK_RESTRICTED_ERROR_CODE;
}

export const SETUP_COMPLETE_MESSAGE = 'First-time setup is already complete';
export const SETUP_UNAVAILABLE_MESSAGE = 'First-time setup is no longer available';

/** What the API answers once the first-time setup may not create an account or store a setting any more. */
export function isSetupClosedError(error: unknown): boolean {
  const { status } = (error ?? {}) as { status?: number };
  return (
    status === 403 &&
    [SETUP_COMPLETE_MESSAGE, SETUP_UNAVAILABLE_MESSAGE].includes(getApiErrorMessage(error as ApiError))
  );
}

/** The machine-readable `code` some server errors carry next to their message. */
export function getApiErrorCode(error: ApiError | Error): string | undefined {
  const code = ((error as ApiError).body as { code?: unknown } | undefined)?.code;
  return typeof code === 'string' ? code : undefined;
}

/** What a 403 the license causes says: its code and the names of the missing modules or reached limits. */
export interface LicenseRefusal {
  code: LicenseRefusalCode;
  modules: string[];
  usageLimits: string[];
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
}

/** The license refusal a 403 carries (its `code` is a {@link LicenseRefusalCode}), or null for any other error. */
export function getLicenseRefusal(error: unknown): LicenseRefusal | null {
  const apiError = error as ApiError | undefined;
  if (apiError?.status !== 403) return null;
  const body = apiError.body as { code?: unknown; modules?: unknown; usageLimits?: unknown } | undefined;
  if (!isLicenseRefusalCode(body?.code)) return null;
  return { code: body.code, modules: stringList(body.modules), usageLimits: stringList(body.usageLimits) };
}

/** Whether `error` is a 403 the license causes, as opposed to a missing permission or another refusal. */
export function isLicenseRefusal(error: unknown): boolean {
  return getLicenseRefusal(error) !== null;
}

export function getTranslationKeyForApiError(props: Props) {
  let errorMessage = getApiErrorMessage(props.error);

  // A coded error (e.g. SESSION_DURATION_ESTIMATE_REQUIRED) is translated by its code, not its English message.
  const code = getApiErrorCode(props.error);
  if (code && props.tExists(props.baseTranslationKey + '.' + code, { succeedIfKeyIsObject: true })) {
    return { key: props.baseTranslationKey + '.' + code, errorMessage };
  }

  // Initialization wraps setup errors; retain their actionable configuration guidance.
  errorMessage = errorMessage.replace(/^METER_INITIALIZATION_FAILED: (?=METER_NOT_CONFIGURED: )/, '');

  let errorMessageTranslationKey = errorMessage;

  let fullKey = props.baseTranslationKey + '.' + errorMessageTranslationKey;

  const prefixed =
    /^(FLOW_EXECUTION_ERROR|METER_NOT_CONFIGURED|METER_INITIALIZATION_FAILED|METER_SWITCH_FAILED|METER_SETTLEMENT_FAILED|METER_SHARING_UNSUPPORTED): ([\s\S]*)$/.exec(
      errorMessage,
    );
  if (prefixed) {
    errorMessageTranslationKey = prefixed[1];
    errorMessage = prefixed[2];

    fullKey = props.baseTranslationKey + '.' + errorMessageTranslationKey;
  }

  const translationExists = props.tExists(fullKey, { succeedIfKeyIsObject: true });

  const fullBaseKey = translationExists
    ? props.baseTranslationKey + '.' + errorMessageTranslationKey
    : props.baseTranslationKey + '.' + (props.fallbackKey ?? 'generic');

  return { key: fullBaseKey, errorMessage };
}
