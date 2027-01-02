import type { Logger } from '@nestjs/common';
import { X509Certificate } from 'crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, statSync } from 'fs';
import { tmpdir } from 'os';
import { join, relative } from 'path';
import { inspect } from 'util';
import { loadConfiguredTls, warnIfHostNotCovered } from './configured-tls';
import { encryptKey, type GeneratedCertificate, generateCertificate, writeTlsFile } from './tls-files.test-fixture';

const DAY_MS = 24 * 60 * 60 * 1000;

// Generating real keys can take a while on a busy machine.
jest.setTimeout(60_000);

describe('loadConfiguredTls', () => {
  const logger = { log: jest.fn(), warn: jest.fn() };
  let directory: string;
  let own: GeneratedCertificate;
  let other: GeneratedCertificate;
  let certPath: string;
  let keyPath: string;

  const load = (cert = certPath, key = keyPath) =>
    loadConfiguredTls({ SSL_CERT_FILE: cert, SSL_KEY_FILE: key }, logger as unknown as Logger);

  /** The message of the refusal, after checking that nothing of any file is in it or in the log. */
  async function refusal(cert = certPath, key = keyPath): Promise<string> {
    const error: Error = await load(cert, key).then(
      () => {
        throw new Error('expected the files to be refused');
      },
      (reason) => reason,
    );
    const reported = `${inspect(error)} ${JSON.stringify([logger.log.mock.calls, logger.warn.mock.calls])}`;
    expect(reported).not.toContain('-----BEGIN');
    expect(reported).not.toContain('no pem content');
    for (const content of [own.key, own.cert, other.key]) expect(reported).not.toContain(content.split('\n')[1].trim());
    return error.message;
  }

  beforeAll(async () => {
    [own, other] = await Promise.all([generateCertificate(['access.example']), generateCertificate(['other.example'])]);
  });

  beforeEach(() => {
    jest.clearAllMocks();
    directory = mkdtempSync(join(tmpdir(), 'attraccess-tls-'));
    certPath = writeTlsFile(directory, 'fullchain.pem', own.cert);
    keyPath = writeTlsFile(directory, 'privkey.pem', own.key, 0o640);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(directory, { recursive: true, force: true });
  });

  it('is not used without the settings', async () => {
    await expect(loadConfiguredTls({}, logger as unknown as Logger)).resolves.toBeUndefined();
  });

  it('loads the pair, also from relative paths, and leaves the files as they are', async () => {
    const tls = await load(relative(process.cwd(), certPath), relative(process.cwd(), keyPath));

    expect(tls).toMatchObject({ cert: Buffer.from(own.cert), key: Buffer.from(own.key), certPath });
    expect(statSync(keyPath).mode & 0o777).toBe(0o640);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('names a missing file', async () => {
    const missing = join(directory, 'missing.pem');
    await expect(refusal(missing)).resolves.toMatch(`SSL_CERT_FILE: the file ${missing} does not exist`);
    await expect(refusal(certPath, missing)).resolves.toMatch(`SSL_KEY_FILE: the file ${missing} does not exist`);
  });

  const itUnlessRoot = process.getuid?.() === 0 ? it.skip : it;
  itUnlessRoot('names a file it may not read, and the user it runs as', async () => {
    chmodSync(keyPath, 0o000);
    const message = await refusal();
    expect(message).toContain(`SSL_KEY_FILE: no permission to read ${keyPath}`);
    expect(message).toContain(`user id ${process.getuid?.()}`);
  });

  it('names a folder in place of a file', async () => {
    const folder = join(directory, 'folder.pem');
    mkdirSync(folder);
    await expect(refusal(folder)).resolves.toMatch(`SSL_CERT_FILE: ${folder} is a folder`);
  });

  it('refuses a device and a file far too large for a certificate', async () => {
    const large = writeTlsFile(directory, 'large.pem', Buffer.alloc(1024 * 1024 + 1));
    await expect(refusal('/dev/null')).resolves.toMatch('SSL_CERT_FILE: /dev/null is not a regular file');
    await expect(refusal(certPath, large)).resolves.toMatch(`SSL_KEY_FILE: ${large} is not a regular file of at most`);
  });

  it('refuses text that is no certificate or no key', async () => {
    const text = writeTlsFile(directory, 'text.pem', 'no pem content');
    await expect(refusal(text)).resolves.toMatch(`SSL_CERT_FILE: ${text} does not contain a valid certificate`);
    await expect(refusal(certPath, text)).resolves.toMatch(
      `SSL_KEY_FILE: ${text} does not contain a valid private key`,
    );
  });

  it('refuses a binary certificate and a damaged intermediate one', async () => {
    const binary = writeTlsFile(directory, 'cert.der', new X509Certificate(own.cert).raw);
    const damaged = writeTlsFile(
      directory,
      'damaged.pem',
      `${own.cert}\n-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----\n`,
    );
    const joined = writeTlsFile(directory, 'joined.pem', `${own.cert.trimEnd()}${own.ca}`);
    await expect(refusal(joined)).resolves.toMatch('must start on its own line');
    await expect(refusal(binary)).resolves.toMatch(`SSL_CERT_FILE: ${binary} cannot be used`);
    await expect(refusal(damaged)).resolves.toMatch(`SSL_CERT_FILE: ${damaged} cannot be used`);
  });

  it('explains how to provide a password-protected key', async () => {
    const encrypted = writeTlsFile(directory, 'encrypted.pem', encryptKey(own.key));
    const message = await refusal(certPath, encrypted);
    expect(message).toContain(`SSL_KEY_FILE: the key in ${encrypted} is protected by a password`);
    expect(message).toContain('openssl pkey');
  });

  it('refuses a key of another certificate, a chain in the wrong order and swapped files', async () => {
    const otherKey = writeTlsFile(directory, 'other.key', other.key);
    const reversed = writeTlsFile(directory, 'reversed.pem', `${own.ca}\n${own.cert}`);
    for (const message of [await refusal(certPath, otherKey), await refusal(reversed)]) {
      expect(message).toContain('SSL_KEY_FILE: the key in');
      expect(message).toContain('SSL_CERT_FILE');
      expect(message).toContain('must come first');
      expect(message).toContain('swapped');
    }
    await expect(refusal(keyPath, certPath)).resolves.toContain('swapped');
  });

  it.each([
    ['expired', 400, 'expired on'],
    ['not yet valid', -10, 'only valid from'],
  ])('only warns about a certificate that is %s', async (_state, days, warning) => {
    const now = Date.now() + days * DAY_MS;
    jest.spyOn(Date, 'now').mockReturnValue(now);
    await expect(load()).resolves.toBeDefined();
    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining(warning));
  });

  it('warns about another host only once the Application URL is known', async () => {
    const tls = await load();
    for (const url of [undefined, 'https://access.example']) {
      warnIfHostNotCovered(tls, url, logger as unknown as Logger);
    }
    expect(logger.warn).not.toHaveBeenCalled();
    warnIfHostNotCovered(tls, 'https://10.0.0.1', logger as unknown as Logger);
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('is not valid for 10.0.0.1'));
  });
});
