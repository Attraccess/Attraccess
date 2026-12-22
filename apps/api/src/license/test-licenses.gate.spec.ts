import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { signKeyList, type KeyListPayload } from '@attraccess/license-server-protocol';
import { verifyKeyListWith } from '../license-server/managed-license-keys.service';
import { resolveLicenseKey, resolveLicenseKeys } from './license.service';
import {
  ACCEPTS_TEST_LICENSES,
  acceptedLicensePublicKeys,
  readDevelopmentLicenseKeys,
  type LicensePublicKeys,
} from './test-licenses.gate';
import { TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY } from './test-only-worthless-license-public-key';

/** The committed TEST seed; it lives outside apps/api/src, so it is read as text. */
const TEST_SEED = readFileSync(
  join(__dirname, '../../../../scripts/dev/test-license/test-only-worthless-license-seed.mjs'),
  'utf8',
).match(/TEST_ONLY_WORTHLESS_LICENSE_SEED = '([^']+)'/)?.[1] as string;

/** Stands in for the real Licenso key, whose private half never leaves the license server. */
function keyPair() {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  return {
    seed: privateKey.export({ format: 'jwk' }).d as string,
    publicKey: publicKey.export({ format: 'jwk' }).x as string,
  };
}

const DEVICE = 'att.example.com';

async function licenseKey(seed: string, options: { device?: string; lifetimeSeconds?: number } = {}) {
  const { createLicense } = await import('@licenso/manager');
  return createLicense(
    {
      deviceIdentifier: options.device ?? DEVICE,
      modules: { billing: true, reservations: true, sso: false },
      usageLimits: { users: 2 },
      lid: 'dev-test-1',
    },
    { privateKeyBytes: Buffer.from(seed, 'base64url'), lifetimeSeconds: options.lifetimeSeconds ?? 3600 },
  );
}

const keyList = (seed: string, over: Partial<KeyListPayload> = {}) =>
  signKeyList(
    {
      format: 'attraccess-key-list',
      v: 1,
      instanceId: 'inst-1',
      version: 1,
      issuedAt: '2026-01-01T00:00:00.000Z',
      keys: [{ lid: 'lid-a', key: 'key-a' }],
      ...over,
    },
    seed,
  );

describe('TEST license gate', () => {
  const production = keyPair();
  const productionOnly: LicensePublicKeys = { production: production.publicKey };
  const withTestKey: LicensePublicKeys = {
    production: production.publicKey,
    development: TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY,
  };

  it('is off when the build defines nothing (Jest, ts-node, the other webpack configs)', () => {
    expect(ACCEPTS_TEST_LICENSES).toBe(false);
    expect(acceptedLicensePublicKeys({ LICENSO_PUBLIC_KEY: 'prod' })).toEqual({ production: 'prod' });
  });

  it('cleans dist/apps/api in every build, so a production build keeps no file of a development build', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const config = require('../../webpack.config.js') as (env?: Record<string, unknown>) => {
      output: { clean?: boolean };
    };

    expect(config({}).output.clean).toBe(true);
    expect(config({ testLicenses: true }).output.clean).toBe(true);
  });

  it('commits a TEST key pair whose halves belong together', async () => {
    const token = await licenseKey(TEST_SEED);
    const { verifyLicense } = await import('@licenso/client');
    await expect(verifyLicense(token, TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY, DEVICE)).resolves.toMatchObject({
      valid: true,
    });
  });

  describe('gate off (production builds)', () => {
    it('refuses a TEST-signed key with "Bad signature", as a commercial key', async () => {
      const state = await resolveLicenseKey(await licenseKey(TEST_SEED), DEVICE, productionOnly);
      expect(state).toMatchObject({ kind: 'commercial', valid: false, reason: 'Bad signature', modules: [] });
    });

    it('never reads the development slot', async () => {
      const read = jest.fn().mockResolvedValue(['a TEST key']);
      await expect(readDevelopmentLicenseKeys(read)).resolves.toEqual([]);
      await expect(readDevelopmentLicenseKeys(read, false)).resolves.toEqual([]);
      expect(read).not.toHaveBeenCalled();
    });

    it('rejects a key list signed with the TEST seed', () => {
      expect(verifyKeyListWith(keyList(TEST_SEED), productionOnly)).toEqual({ ok: false, reason: 'bad-signature' });
    });
  });

  describe('gate on (development builds)', () => {
    it('accepts a TEST-signed key as a development key with its modules and limits', async () => {
      const state = await resolveLicenseKey(await licenseKey(TEST_SEED), DEVICE, withTestKey);
      expect(state).toMatchObject({
        kind: 'development',
        valid: true,
        modules: ['billing', 'reservations'],
        usageLimits: { users: 2 },
      });
      expect(state.expiresAt).toEqual(expect.any(String));
    });

    it('keeps production-signed keys commercial', async () => {
      const state = await resolveLicenseKey(await licenseKey(production.seed), DEVICE, withTestKey);
      expect(state).toMatchObject({ kind: 'commercial', valid: true, modules: ['billing', 'reservations'] });
    });

    it('reports an expired or wrong-URL TEST key as a development key with the TEST check reason', async () => {
      const [expired, otherUrl] = await resolveLicenseKeys(
        [await licenseKey(TEST_SEED, { lifetimeSeconds: -3600 }), await licenseKey(TEST_SEED, { device: 'other' })],
        async () => `https://${DEVICE}`,
        withTestKey,
      );
      expect(expired).toMatchObject({ kind: 'development', valid: false, reason: 'Expired' });
      expect(expired.expiresAt).toEqual(expect.any(String));
      expect(otherUrl).toMatchObject({ kind: 'development', valid: false, reason: 'Device mismatch' });
    });

    it('leaves a key signed with any other key a commercial key with "Bad signature"', async () => {
      const state = await resolveLicenseKey(await licenseKey(keyPair().seed), DEVICE, withTestKey);
      expect(state).toMatchObject({ kind: 'commercial', valid: false, reason: 'Bad signature' });
    });

    it('reads the development slot', async () => {
      const read = jest.fn().mockResolvedValue(['a TEST key']);
      await expect(readDevelopmentLicenseKeys(read, true)).resolves.toEqual(['a TEST key']);
    });

    it('accepts key lists signed with the TEST seed or the production key, and nothing else', () => {
      expect(verifyKeyListWith(keyList(TEST_SEED), withTestKey)).toMatchObject({ ok: true });
      expect(verifyKeyListWith(keyList(production.seed), withTestKey)).toMatchObject({ ok: true });
      expect(verifyKeyListWith(keyList(keyPair().seed), withTestKey)).toEqual({ ok: false, reason: 'bad-signature' });
    });
  });
});
