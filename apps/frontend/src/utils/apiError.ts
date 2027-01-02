import { TExists, TFunction, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError } from '@attraccess/react-query-client';
import {
  isLicenseRefusalCode,
  LicenseRefusalCode,
  NETWORK_RESTRICTED_ERROR_CODE,
} from '@attraccess/application-models';
import API_ERROR_TRANSLATIONS_DE from '../global-translations/api-errors.de.json';
import API_ERROR_TRANSLATIONS_EN from '../global-translations/api-errors.en.json';

export interface Props {
  error: ApiError | Error;
  t: TFunction;
  tExists: TExists;
  baseTranslationKey: string;
  fallbackKey?: string;
}

const API_ERRORS = { de: API_ERROR_TRANSLATIONS_DE, en: API_ERROR_TRANSLATIONS_EN };

/** How Chrome, Safari and Firefox word a `fetch` that got no answer. Any other TypeError is a programming error. */
const NETWORK_FAILURE =
  /^(failed to fetch|network error$|load failed|networkerror when attempting to fetch resource|the network connection was lost|the internet connection appears to be offline|could not connect to the server|a server with the specified hostname could not be found)\b/i;

/** Status phrases that say nothing: what the API, a proxy or the client answers without a message of its own. */
const DEFAULT_SERVER_PHRASE =
  /^(internal server error|not implemented|bad gateway|service unavailable|gateway time-?out|request failed with status \d+)$/i;

/** Fallback keys that name no particular action. */
const GENERAL_FALLBACKS = new Set(['generic', 'unexpectedError']);

function rawErrorMessage(error: ApiError | Error): string {
  return String(((error as ApiError).body as { message?: string | string[] } | undefined)?.message ?? error.message);
}

/** Whether a request got no answer at all, as opposed to a refusal or a programming error. */
export function isNetworkFailure(error: unknown): boolean {
  const { name, message } = (error ?? {}) as Partial<Error>;
  return name === 'TypeError' && NETWORK_FAILURE.test(message ?? '');
}

/** Which translated `api-errors` entry stands in for a failure that brings no message worth showing. */
function transportFailureKey(error: ApiError | Error): 'NetworkError' | 'ServerError' | undefined {
  if (isNetworkFailure(error)) return 'NetworkError';
  if ((error as ApiError).status >= 500 && DEFAULT_SERVER_PHRASE.test(rawErrorMessage(error))) return 'ServerError';
  return undefined;
}

/**
 * The server's error message (NestJS `body.message`), falling back to the transport error message. A request that got
 * no answer, or a server error without a message of its own, gives a sentence in the app's language instead.
 */
export function getApiErrorMessage(error: ApiError | Error): string {
  const failure = transportFailureKey(error);
  if (failure) return API_ERRORS[useTranslationState.getState().language][failure].description;
  return rawErrorMessage(error);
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

  // A caller with a fallback of its own says what became of the action, which the general text cannot.
  const failure = GENERAL_FALLBACKS.has(props.fallbackKey ?? 'generic') ? transportFailureKey(props.error) : undefined;
  if (failure && props.tExists(props.baseTranslationKey + '.' + failure, { succeedIfKeyIsObject: true })) {
    return { key: props.baseTranslationKey + '.' + failure, errorMessage };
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
