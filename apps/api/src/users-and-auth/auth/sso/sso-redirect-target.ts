import type { Request } from 'express';
import type { ApprovedOriginsService } from '../../../common/security/approved-origins.service';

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
