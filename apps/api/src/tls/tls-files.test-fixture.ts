import { createPrivateKey } from 'crypto';
import { writeFileSync } from 'fs';
import { createCA, createCert } from 'mkcert';
import { join } from 'path';

export type GeneratedCertificate = { cert: string; key: string; ca: string };

/** A real certificate for the given hosts, signed by a new test authority. */
export async function generateCertificate(domains: string[], validity = 365): Promise<GeneratedCertificate> {
  const ca = await createCA({
    organization: 'Attraccess tests',
    countryCode: 'DE',
    state: 'Hamburg',
    locality: 'Hamburg',
    validity: 365,
  });
  const { cert, key } = await createCert({ ca, domains, validity });
  return { cert, key, ca: ca.cert };
}

export function encryptKey(key: string): string {
  return createPrivateKey(key)
    .export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase: 'secret' })
    .toString();
}

export function writeTlsFile(directory: string, name: string, content: string | Buffer, mode = 0o644): string {
  const path = join(directory, name);
  writeFileSync(path, content, { mode });
  return path;
}
