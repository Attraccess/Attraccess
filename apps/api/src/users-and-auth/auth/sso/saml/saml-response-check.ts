import { HttpException } from '@nestjs/common';

/**
 * Tells a SAML response that node-saml refused apart from a server fault, so a refused response is answered as a
 * failed sign-in (401) and not as an internal error (500).
 *
 * On the callback node-saml validates the posted response between two points this module marks on the request:
 * after the per-request options are built and before the strategy's `validate()` runs. node-saml reports a refused
 * response (bad signature, wrong audience, expired, unknown or reused InResponseTo, replayed assertion) as a plain
 * `Error`. A plain error raised between those points is such a refusal, unless it came from the shared store, which
 * {@link markSamlStoreFailure} tags. Errors before the options exist, after `validate()` starts, or that are already
 * HTTP exceptions (for example a 503 from Valkey) keep their own status.
 */
const RESPONSE_CHECK = Symbol.for('attraccess.samlResponseCheck');
const STORE_FAILURE = Symbol.for('attraccess.samlStoreFailure');

type ResponseCheck = 'validating' | 'validated';
type CheckedRequest = { [RESPONSE_CHECK]?: ResponseCheck };

/** node-saml is about to validate the posted response. */
export function markSamlResponseValidating(request: object | undefined): void {
  if (request) (request as CheckedRequest)[RESPONSE_CHECK] = 'validating';
}

/** node-saml accepted the response; what fails from here on is not the response's fault. */
export function markSamlResponseValidated(request: object | undefined): void {
  if (request) (request as CheckedRequest)[RESPONSE_CHECK] = 'validated';
}

/** Tags an error thrown by the shared store, so a store fault is not taken for a refused response. */
export function markSamlStoreFailure(error: unknown): never {
  if (typeof error === 'object' && error !== null) {
    Object.defineProperty(error, STORE_FAILURE, { configurable: true, value: true });
  }
  throw error;
}

/** True when `error` is node-saml refusing the response posted with `request`. */
export function isRefusedSamlResponse(request: object | undefined, error: unknown): error is Error {
  return (
    (request as CheckedRequest | undefined)?.[RESPONSE_CHECK] === 'validating' &&
    error instanceof Error &&
    !(error instanceof HttpException) &&
    !(error as { [STORE_FAILURE]?: boolean })[STORE_FAILURE]
  );
}
