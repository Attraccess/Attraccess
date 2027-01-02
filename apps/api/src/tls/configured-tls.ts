import type { Logger } from '@nestjs/common';
import { createPrivateKey, type KeyObject, X509Certificate } from 'crypto';
import { readFile, stat } from 'fs/promises';
import { resolve } from 'path';
import { createSecureContext } from 'tls';
import type { AppConfigType } from '../config/app.config';
import { certificateCoversHost, certificateHost } from './certificate-host';

export type TlsPair = { cert: Buffer; key: Buffer };
export type ConfiguredTls = TlsPair & { certificate: X509Certificate; certPath: string };

type FileVariable = 'SSL_CERT_FILE' | 'SSL_KEY_FILE';

/** Far above any certificate chain; keeps a wrong path from filling the memory. */
const MAX_FILE_BYTES = 1024 * 1024;

const SWAPPED_HINT = 'Check that SSL_KEY_FILE and SSL_CERT_FILE are not swapped.';

/** Names an error without its text, so nothing of a file can end up in a message. */
export function errorCode(error: unknown): string {
  return (error as NodeJS.ErrnoException)?.code ?? 'unknown error';
}

function readFailure(variable: FileVariable, path: string, error: unknown): Error {
  const code = errorCode(error);
  const user = process.getuid ? `user id ${process.getuid()}` : 'the current user';
  switch (code) {
    case 'ENOENT':
    case 'ENOTDIR':
      return new Error(
        `${variable}: the file ${path} does not exist, or it is a link to a missing file. Correct the path; in Docker, mount the file into the container.`,
      );
    case 'EACCES':
    case 'EPERM':
      return new Error(
        `${variable}: no permission to read ${path}. Attraccess runs as ${user}: make the file and its folders readable for it.`,
      );
    case 'EISDIR':
      return new Error(
        `${variable}: ${path} is a folder, not a file. Docker creates a folder when the mounted file does not exist on the host: remove the folder and put the file there.`,
      );
    default:
      return new Error(`${variable}: ${path} could not be read as ${user} (${code}).`);
  }
}

async function readConfiguredFile(variable: FileVariable, path: string): Promise<Buffer> {
  try {
    const stats = await stat(path);
    // A pipe or device could block the start or never end. A folder gets its own message from readFile.
    if (stats.isDirectory() || (stats.isFile() && stats.size <= MAX_FILE_BYTES)) return await readFile(path);
  } catch (error) {
    throw readFailure(variable, path, error);
  }
  throw new Error(`${variable}: ${path} is not a regular file of at most 1 MB. Set the path of a PEM file.`);
}

function parseCertificate(cert: Buffer, path: string): X509Certificate {
  let certificate: X509Certificate;
  try {
    certificate = new X509Certificate(cert);
  } catch (error) {
    throw new Error(
      `SSL_CERT_FILE: ${path} does not contain a valid certificate in PEM format (${errorCode(error)}). Each certificate must start on its own line. ${SWAPPED_HINT}`,
      {
        cause: error,
      },
    );
  }
  try {
    // Also reads the intermediate certificates, and refuses a binary (DER) file.
    createSecureContext({ cert });
  } catch (error) {
    throw new Error(
      `SSL_CERT_FILE: ${path} cannot be used (${errorCode(error)}). Every certificate in it must be complete, in PEM format and have a key that is long enough.`,
      { cause: error },
    );
  }
  return certificate;
}

function parseKey(key: Buffer, path: string): KeyObject {
  try {
    return createPrivateKey(key);
  } catch (error) {
    const isEncrypted = /BEGIN ENCRYPTED PRIVATE KEY|Proc-Type: 4,ENCRYPTED/.test(key.toString('latin1'));
    if (isEncrypted || errorCode(error) === 'ERR_MISSING_PASSPHRASE') {
      throw new Error(
        `SSL_KEY_FILE: the key in ${path} is protected by a password, which Attraccess does not support. Create a copy without a password, for example with "openssl pkey -in <key file> -out <new key file>", and set SSL_KEY_FILE to it.`,
        { cause: error },
      );
    }
    throw new Error(`SSL_KEY_FILE: ${path} does not contain a valid private key in PEM format. ${SWAPPED_HINT}`, {
      cause: error,
    });
  }
}

function assertPairMatches(tls: ConfiguredTls, privateKey: KeyObject, keyPath: string): void {
  if (!tls.certificate.checkPrivateKey(privateKey)) {
    throw new Error(
      `SSL_KEY_FILE: the key in ${keyPath} does not belong to the first certificate in ${tls.certPath} (SSL_CERT_FILE). The certificate of this server must come first in the file, followed by the intermediate ones. ${SWAPPED_HINT}`,
    );
  }
  try {
    createSecureContext({ cert: tls.cert, key: tls.key });
  } catch (error) {
    throw new Error(
      `SSL_KEY_FILE and SSL_CERT_FILE: ${keyPath} and ${tls.certPath} cannot be used for https (${errorCode(error)}).`,
      { cause: error },
    );
  }
}

function warnAboutValidity({ certificate, certPath }: ConfiguredTls, logger: Logger): void {
  const now = Date.now();
  if (Date.parse(certificate.validTo) < now) {
    logger.warn(
      `SSL_CERT_FILE: the certificate in ${certPath} expired on ${certificate.validTo}. Renew it and restart Attraccess.`,
    );
  } else if (Date.parse(certificate.validFrom) > now) {
    logger.warn(
      `SSL_CERT_FILE: the certificate in ${certPath} is only valid from ${certificate.validFrom}. Check the certificate and the clock of this server.`,
    );
  }
}

/**
 * The owner's certificate from SSL_KEY_FILE and SSL_CERT_FILE, or undefined when they are not set. Throws with the
 * variable and the path when the files cannot serve https. The files are only read, never changed.
 */
export async function loadConfiguredTls(
  config: Pick<AppConfigType, FileVariable>,
  logger: Logger,
): Promise<ConfiguredTls | undefined> {
  if (!config.SSL_CERT_FILE || !config.SSL_KEY_FILE) return undefined;
  const certPath = resolve(config.SSL_CERT_FILE);
  const keyPath = resolve(config.SSL_KEY_FILE);

  const cert = await readConfiguredFile('SSL_CERT_FILE', certPath);
  const key = await readConfiguredFile('SSL_KEY_FILE', keyPath);
  const tls: ConfiguredTls = { cert, key, certPath, certificate: parseCertificate(cert, certPath) };
  assertPairMatches(tls, parseKey(key, keyPath), keyPath);

  warnAboutValidity(tls, logger);
  logger.log(`Serving https with the certificate in ${certPath}.`);
  return tls;
}

/** Runs once the Application URL is known; without one there is nothing to compare. */
export function warnIfHostNotCovered(tls: ConfiguredTls, applicationUrl: string | undefined, logger: Logger): void {
  const host = certificateHost(applicationUrl);
  if (!host || certificateCoversHost(tls.certificate, host)) return;
  logger.warn(
    `SSL_CERT_FILE: the certificate in ${tls.certPath} is not valid for ${host}, the host of the Application URL. Browsers will warn about it. Use a certificate for this host, or correct the Application URL in the settings.`,
  );
}
