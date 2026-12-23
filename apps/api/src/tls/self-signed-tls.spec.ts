import type { Logger } from '@nestjs/common';
import { X509Certificate } from 'crypto';
import * as fsPromises from 'fs/promises';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { certificateCoversHost } from './certificate-host';
import { loadSelfSignedTls } from './self-signed-tls';

jest.mock('fs/promises', () => {
  const actual = jest.requireActual<typeof import('fs/promises')>('fs/promises');
  return { ...actual, chmod: jest.fn(actual.chmod) };
});

const DAY_MS = 24 * 60 * 60 * 1000;
const URL = 'https://access.example';

// Generating real keys can take a while on a busy machine.
jest.setTimeout(60_000);

describe('loadSelfSignedTls', () => {
  const logger = { log: jest.fn(), warn: jest.fn() };
  let storage: string;
  let certPath: string;
  let keyPath: string;

  const load = (url: string | undefined = URL) => loadSelfSignedTls(storage, url, logger as unknown as Logger);
  const mode = (path: string) => statSync(path).mode & 0o777;

  beforeEach(() => {
    jest.clearAllMocks();
    storage = mkdtempSync(join(tmpdir(), 'attraccess-self-signed-'));
    certPath = join(storage, 'access.example.pem');
    keyPath = join(storage, 'access.example.key');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    rmSync(storage, { recursive: true, force: true });
  });

  it('stores the pair it serves and serves it again at the next start', async () => {
    const first = await load();
    expect(readFileSync(certPath)).toEqual(first.cert);
    expect(readFileSync(keyPath)).toEqual(first.key);
    expect(mode(keyPath)).toBe(0o600);
    expect(readdirSync(storage).sort()).toEqual(['access.example.key', 'access.example.pem']);

    await expect(load()).resolves.toEqual(first);
  });

  it('restricts an existing key that is reused', async () => {
    const first = await load();
    chmodSync(keyPath, 0o644);
    await expect(load()).resolves.toEqual(first);
    expect(mode(keyPath)).toBe(0o600);
  });

  it('only warns when the storage does not support restricting the key', async () => {
    jest.mocked(fsPromises.chmod).mockRejectedValueOnce(Object.assign(new Error('no'), { code: 'EPERM' }));
    await expect(load()).resolves.toBeDefined();
    expect(logger.warn).toHaveBeenCalledWith(expect.stringContaining('EPERM'));
  });

  it.each([
    [334, true],
    [336, false],
  ])('after %i days the stored certificate is still served: %s', async (days, reused) => {
    const first = await load();
    jest.spyOn(Date, 'now').mockReturnValue(Date.now() + days * DAY_MS);
    const second = await load();
    expect(second.cert.equals(first.cert)).toBe(reused);
  });

  it.each([
    ['a damaged certificate', () => writeFileSync(certPath, 'damaged'), 'damaged'],
    ['a damaged key', () => writeFileSync(keyPath, 'damaged'), 'damaged'],
    ['a missing key', () => rmSync(keyPath), 'no stored one'],
    [
      'a pair for another host',
      () => {
        writeFileSync(certPath, readFileSync(join(storage, 'other.example.pem')));
        writeFileSync(keyPath, readFileSync(join(storage, 'other.example.key')));
      },
      'not valid for access.example',
    ],
    [
      'a key of another certificate',
      () => writeFileSync(keyPath, readFileSync(join(storage, 'other.example.key'))),
      'do not belong together',
    ],
  ])('replaces %s and logs why', async (_case, change, reason) => {
    const first = await load();
    await load('https://other.example');
    logger.log.mockClear();
    change();

    const second = await load();
    expect(second.cert.equals(first.cert)).toBe(false);
    expect(readFileSync(certPath)).toEqual(second.cert);
    expect(logger.log).toHaveBeenCalledWith(expect.stringContaining(reason));
    await expect(load()).resolves.toEqual(second);
  });

  it.each([
    ['https://other.example', 'other.example'],
    ['https://192.168.1.5:3000', '192.168.1.5'],
    ['https://[fd00::5]:3000', 'fd00::5'],
    [undefined, 'localhost'],
  ])('creates and reuses a certificate for %p that also covers this machine', async (url, host) => {
    // The default parameter would hide the missing address.
    const start = () => loadSelfSignedTls(storage, url, logger as unknown as Logger);
    const pair = await start();
    const certificate = new X509Certificate(pair.cert);
    for (const covered of [host, 'localhost', '127.0.0.1']) {
      expect(certificateCoversHost(certificate, covered)).toBe(true);
    }
    await expect(start()).resolves.toEqual(pair);
  });

  it('fails when the pair cannot be stored, and leaves no temporary file', async () => {
    mkdirSync(keyPath);
    await expect(load()).rejects.toThrow();
    expect(readdirSync(storage)).toEqual(['access.example.key']);
  });
});
