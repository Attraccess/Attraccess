import type { X509Certificate } from 'crypto';
import { isIP } from 'net';

/** The host of the Application URL as a certificate names it: IPv6 without brackets, no trailing dot. */
export function certificateHost(applicationUrl: string | undefined): string | undefined {
  if (!applicationUrl || !URL.canParse(applicationUrl)) return undefined;
  const { hostname } = new URL(applicationUrl);
  return hostname.replace(/^\[(.*)\]$/, '$1').replace(/\.$/, '') || undefined;
}

/** Only alternative names count, as in browsers: they ignore the common name. */
export function certificateCoversHost(certificate: X509Certificate, host: string): boolean {
  // checkIP throws for a name, checkHost never matches an address.
  if (isIP(host)) return certificate.checkIP(host) !== undefined;
  return certificate.checkHost(host, { subject: 'never' }) !== undefined;
}
