import { Request } from 'express';
import type { SsoSamlConfigurationRecord } from '@attraccess/application-models';
import type { SsoIdentityCheckBinding } from '../../identity-check/sso-identity-check-request';

/** How long a started SAML sign-in stays answerable: the browser cookie and the AuthnRequest ID share it. */
export const SAML_LOGIN_LIFETIME_MS = 10 * 60 * 1000;

/**
 * One SAML sign-in this browser started, as kept in its signed login cookie. On the callback it is the verified
 * cookie: the assertion must answer `requestId`, the IdP must return `relayState`, and the user goes to `redirectTo`.
 */
export interface SamlLoginState {
  providerId: number;
  /** ID of the AuthnRequest sent to the identity provider. */
  requestId: string;
  /** Random handle sent as RelayState instead of the redirect address. */
  relayState: string;
  /** Where the browser goes after signing in, validated when the sign-in started. */
  redirectTo: string;
  /** Epoch milliseconds after which the sign-in can no longer complete. */
  expiresAt: number;
  /** Set when a signed-in user proves themselves again instead of signing in. */
  identityCheck?: SsoIdentityCheckBinding;
}

/** Longest accepted `redirectTo`: it travels in the sign-in cookie, which browsers drop beyond about 4 KB. */
export const SAML_REDIRECT_TO_MAX_LENGTH = 2048;

export interface SSOSamlRequestOptions {
  /** Which SAML endpoint this request is: the sign-in start or the identity provider's answer. */
  phase: 'login' | 'callback';
  providerId: number;
  samlConfiguration: SsoSamlConfigurationRecord;
  callbackUrl: string;
  /** The sign-in being started (login) or answered (callback, verified from the cookie). */
  loginState?: SamlLoginState;
}

export type SSOSamlRequest = Request & {
  /** The verified sign-in cookie of a callback, null when it had none; set before anything can refuse the callback. */
  answeredLogin?: SamlLoginState | null;
  ssoSamlOptions?: SSOSamlRequestOptions;
};
