import type { Logger } from '@nestjs/common';
import { createPrivateKey, randomUUID, X509Certificate } from 'crypto';
import { chmod, readFile, rename, rm, stat, writeFile } from 'fs/promises';
import { createCA, createCert } from 'mkcert';
import { join } from 'path';
import { createSecureContext } from 'tls';
import { certificateCoversHost, certificateHost } from './certificate-host';
import { errorCode, type TlsPair } from './configured-tls';

const VALIDITY_DAYS = 365;
const RENEWAL_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

type StoredPair = { pair: TlsPair } | { renewalReason: string };

async function readStoredPair(certPath: string, keyPath: string, host: string): Promise<StoredPair> {
  let pair: TlsPair;
  let certificate: X509Certificate;
  try {
    pair = { cert: await readFile(certPath), key: await readFile(keyPath) };
  } catch (error) {
    const code = errorCode(error);
    return {
      renewalReason: code === 'ENOENT' ? 'there is no stored one yet' : `the stored one cannot be read (${code})`,
    };
  }
  try {
    certificate = new X509Certificate(pair.cert);
    if (!certificate.checkPrivateKey(createPrivateKey(pair.key))) {
      return { renewalReason: 'the stored key and certificate do not belong together' };
    }
    createSecureContext(pair);
  } catch {
    return { renewalReason: 'the stored files are damaged' };
  }
  if (!certificateCoversHost(certificate, host)) return { renewalReason: `the stored one is not valid for ${host}` };
  if (Date.parse(certificate.validTo) - Date.now() <= RENEWAL_DAYS * DAY_MS) {
    return { renewalReason: `the stored one is only valid until ${certificate.validTo}` };
  }
  return { pair };
}

async function createPair(host: string): Promise<TlsPair> {
  const ca = await createCA({
    organization: 'Attraccess',
    countryCode: 'DE',
    state: 'Hamburg',
    locality: 'Hamburg',
    validity: VALIDITY_DAYS,
  });
  const { cert, key } = await createCert({
    ca: { key: ca.key, cert: ca.cert },
    domains: [...new Set(['127.0.0.1', 'localhost', host])],
    validity: VALIDITY_DAYS,
  });
  return { cert: Buffer.from(cert), key: Buffer.from(key) };
}

/** Replaces the file as a whole: no reader sees half of it, and the mode of an earlier file does not stay. */
async function replaceFile(path: string, content: Buffer, mode: number): Promise<void> {
  const temporary = `${path}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, content, { mode });
    await rename(temporary, path);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

async function restrictKey(keyPath: string, logger: Logger): Promise<void> {
  let problem: string | undefined;
  try {
    await chmod(keyPath, 0o600);
    // Some file systems accept the change and ignore it.
    const { mode } = await stat(keyPath);
    if (mode & 0o077) problem = `its mode is still ${(mode & 0o777).toString(8)}`;
  } catch (error) {
    problem = errorCode(error);
  }
  if (!problem) return;
  logger.warn(`Could not restrict ${keyPath} to its owner (${problem}). Make sure that no other user can read it.`);
}

/** The self-signed certificate for the Application URL: the stored one while it fits, otherwise a new one. */
export async function loadSelfSignedTls(
  storageRoot: string,
  applicationUrl: string | undefined,
  logger: Logger,
): Promise<TlsPair> {
  // Before the first-time setup there is no address yet: the certificate is then for this machine only.
  const host = certificateHost(applicationUrl) ?? 'localhost';
  // A colon (IPv6) is not allowed in file names on every file system.
  const basePath = join(storageRoot, host.replaceAll(':', '-'));
  const certPath = `${basePath}.pem`;
  const keyPath = `${basePath}.key`;

  const stored = await readStoredPair(certPath, keyPath, host);
  if ('pair' in stored) {
    logger.log(`Serving https with the stored self-signed certificate for ${host}.`);
    await restrictKey(keyPath, logger);
    return stored.pair;
  }

  logger.log(`Creating a self-signed certificate for ${host}: ${stored.renewalReason}.`);
  const pair = await createPair(host);
  await replaceFile(keyPath, pair.key, 0o600);
  await replaceFile(certPath, pair.cert, 0o644);
  await restrictKey(keyPath, logger);
  // Not read back: another instance on the same storage may have replaced one of the files by now.
  return pair;
}
