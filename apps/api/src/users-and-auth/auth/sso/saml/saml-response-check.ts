import { HttpException, UnauthorizedException } from '@nestjs/common';

/**
 * Tells a SAML response that node-saml refused apart from a server fault, so a refused response is answered as a
 * failed sign-in (401) and not as an internal error (500).
 *
 * On the callback node-saml validates the posted response between two points marked on the request: once the
 * per-request node-saml instance is built and before the strategy's `validate()` runs. node-saml reports a refused
 * response (bad signature, wrong audience, expired, unknown or reused InResponseTo, replayed assertion) as a plain
 * `Error`. A plain error raised between those points is such a refusal, unless it came from the shared store, which
 * {@link SamlResponseCheck.storeFailure} tags. Errors before that point (provider settings that cannot be built),
 * after `validate()` starts, or that are already HTTP exceptions (for example a 503 from Valkey) keep their status.
 *
 * This relies on passport-saml's order: the options callback, then validation, then `validate()`.
 * `saml-login-binding.integration.spec.ts` and the SAML browser spec pin it against the real library.
 */
const RESPONSE_CHECK = Symbol.for('attraccess.samlResponseCheck');
const STORE_FAILURE = Symbol.for('attraccess.samlStoreFailure');

type CheckedRequest = { [RESPONSE_CHECK]?: 'validating' | 'validated' };

export const SamlResponseCheck = {
  /** node-saml is about to validate the posted response. */
  validating(request: object | undefined): void {
    if (request) (request as CheckedRequest)[RESPONSE_CHECK] = 'validating';
  },

  /** node-saml accepted the response; what fails from here on is not the response's fault. */
  validated(request: object | undefined): void {
    if (request) (request as CheckedRequest)[RESPONSE_CHECK] = 'validated';
  },

  /** Validation never started (the node-saml instance could not be built). */
  reset(request: object | undefined): void {
    if (request) delete (request as CheckedRequest)[RESPONSE_CHECK];
  },

  /** Tags an error thrown by the shared store, so a store fault is not taken for a refused response. */
  storeFailure(error: unknown): never {
    if (typeof error === 'object' && error !== null) {
      Object.defineProperty(error, STORE_FAILURE, { configurable: true, value: true });
    }
    throw error;
  },

  /** True when `error` is node-saml refusing the response posted with `request`. */
  isRefused(request: object | undefined, error: unknown): error is Error {
    return (
      (request as CheckedRequest | undefined)?.[RESPONSE_CHECK] === 'validating' &&
      error instanceof Error &&
      !(error instanceof HttpException) &&
      !(error as { [STORE_FAILURE]?: boolean })[STORE_FAILURE]
    );
  },
};

/** The 401 for a refused response, told apart from the other refusals of a callback. */
export class SamlResponseRejectedException extends UnauthorizedException {
  constructor() {
    super('The SAML response was rejected');
  }
}
