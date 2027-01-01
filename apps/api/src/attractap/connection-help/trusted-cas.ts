import { X509Certificate } from 'crypto';
import { readFileSync } from 'fs';

const CERTIFICATE = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;

/** The certificate authorities a reader trusts: a copy of the firmware's tools/trusted-cas.pem (see there). */
export function readTrustedCas(path: string): string[] {
  const certificates = readFileSync(path, 'utf8').match(CERTIFICATE) ?? [];
  certificates.forEach((pem) => new X509Certificate(pem));
  return certificates;
}
