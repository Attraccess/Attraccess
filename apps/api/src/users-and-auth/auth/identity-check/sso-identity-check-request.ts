import type { SSOProviderType } from '@attraccess/application-models';
import type { Request } from 'express';

/** Query parameter of the SSO login routes that asks for an identity check instead of a sign-in. */
export const SSO_PURPOSE_PARAM = 'purpose';
export const SSO_IDENTITY_CHECK_PURPOSE = 'identity-check';

/** The signed-in user an SSO round trip confirms. Travels in the signed OIDC state or SAML sign-in cookie. */
export interface SsoIdentityCheckBinding {
  userId: number;
  sessionId: string;
}

/** The identity the provider answered with. */
export interface SsoConfirmedIdentity {
  providerType: SSOProviderType;
  providerId: number;
  subject: string;
}

/** An SSO callback that answers an identity check: it must never sign anyone in. */
export interface PendingSsoIdentityCheck extends SsoIdentityCheckBinding {
  redirectTo?: string;
  /** Set by the strategy once the provider's answer is verified. */
  identity?: SsoConfirmedIdentity;
}

type IdentityCheckRequest = { _ssoIdentityCheck?: PendingSsoIdentityCheck };

/** The identity check this SSO callback answers; undefined on a normal sign-in. */
export function pendingSsoIdentityCheck(request: object | undefined): PendingSsoIdentityCheck | undefined {
  return (request as IdentityCheckRequest | undefined)?._ssoIdentityCheck;
}

/** Set only from verified state: the signed OIDC state cookie or the signed SAML sign-in cookie. */
export function markSsoIdentityCheck(request: Request, check: PendingSsoIdentityCheck): void {
  (request as IdentityCheckRequest)._ssoIdentityCheck = check;
}

/** Reads a binding out of verified state. */
export function toSsoIdentityCheckBinding(value: unknown): SsoIdentityCheckBinding | undefined {
  const { userId, sessionId } = (value ?? {}) as Partial<SsoIdentityCheckBinding>;
  return typeof userId === 'number' && typeof sessionId === 'string' ? { userId, sessionId } : undefined;
}
