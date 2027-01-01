import { SSOProviderType } from '@attraccess/application-models';
import type { Request } from 'express';
import type { ApprovedOriginsService } from '../../../common/security/approved-origins.service';
import { getRedirectToFromRequest } from './oidc/oidc-cookie-state-store';
import type { SSOSamlRequest } from './saml/saml.types';

/**
 * Where the browser goes after an SSO callback. The requested address is used only when it is an http(s) address
 * whose origin is approved for browser sessions; any other address (a foreign site, a malformed value) is replaced by
 * the configured application URL, so the sign-in can never be turned into an open redirect. Without a requested
 * address the answer stays without a redirect.
 */
export async function approvedSsoRedirect(
  candidate: string | undefined,
  request: Pick<Request, 'protocol' | 'host'>,
  approvedOrigins: Pick<ApprovedOriginsService, 'isApproved'> | undefined,
  applicationUrl: () => Promise<string | null | undefined>,
): Promise<string | undefined> {
  if (!candidate) return undefined;
  if (approvedOrigins) {
    try {
      const url = new URL(candidate);
      const isWeb = url.protocol === 'https:' || url.protocol === 'http:';
      if (isWeb && (await approvedOrigins.isApproved(url.origin, request))) return url.toString();
    } catch {
      // malformed address: use the application URL
    }
  }
  return (await applicationUrl()) || undefined;
}

/** Callback parameters that belong to a sign-in that went on; the address the browser lands on never carries them. */
const SIGN_IN_PARAMS = ['accountLinking', 'email', 'ssoLinkToken', 'ssoError'];

/** The redirect address without the account-linking and error parameters of an earlier attempt, plus `extra` parameters (e.g. an `ssoError`). */
export function withoutSignInParams(address: string, extra: Record<string, string> = {}): string {
  const url = new URL(address);
  SIGN_IN_PARAMS.forEach((name) => url.searchParams.delete(name));
  Object.entries(extra).forEach(([name, value]) => url.searchParams.set(name, value));
  return url.toString();
}

/**
 * Where an SSO callback sends the browser. OIDC: the address from the verified state (or the callback's own
 * `redirectTo`), if its origin is approved. SAML: the address remembered in this browser's verified sign-in cookie if
 * its origin is approved, otherwise the application URL; posted RelayState is an opaque handle and never used.
 */
export async function ssoCallbackRedirect(
  providerType: SSOProviderType,
  request: Request,
  redirectToQuery: string | undefined,
  approvedOrigins: Pick<ApprovedOriginsService, 'isApproved'> | undefined,
  applicationUrl: () => Promise<string | null | undefined>,
): Promise<string | undefined> {
  if (providerType === SSOProviderType.SAML) {
    const candidate = (request as unknown as SSOSamlRequest).ssoSamlOptions?.loginState?.redirectTo;
    return (
      (await approvedSsoRedirect(candidate, request, approvedOrigins, applicationUrl)) ||
      (await applicationUrl()) ||
      undefined
    );
  }
  const candidate = getRedirectToFromRequest(request as unknown as Record<string, unknown>, redirectToQuery);
  return approvedSsoRedirect(candidate, request, approvedOrigins, applicationUrl);
}
