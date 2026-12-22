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

  it('is off when the build defines nothing (Jest, ts-node)', () => {
    expect(ACCEPTS_TEST_LICENSES).toBe(false);
    expect(acceptedLicensePublicKeys({ LICENSO_PUBLIC_KEY: 'prod' })).toEqual({ production: 'prod' });
  });

  describe('the gate constant as a build defines it', () => {
    const gate = globalThis as { __ATTRACCESS_TEST_LICENSES__?: unknown };
    afterEach(() => delete gate.__ATTRACCESS_TEST_LICENSES__);

    function loadGate(value: unknown): typeof import('./test-licenses.gate') {
      gate.__ATTRACCESS_TEST_LICENSES__ = value;
      let loaded: typeof import('./test-licenses.gate') | undefined;
      jest.isolateModules(() => {
        loaded = require('./test-licenses.gate');
      });
      return loaded as typeof import('./test-licenses.gate');
    }

    it('true: also accepts the TEST key, loaded by the gated require', () => {
      const on = loadGate(true);
      expect(on.ACCEPTS_TEST_LICENSES).toBe(true);
      expect(on.acceptedLicensePublicKeys({ LICENSO_PUBLIC_KEY: 'prod' })).toEqual({
        production: 'prod',
        development: TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY,
      });
    });

    it.each([false, 'true', 1])('%j: off', (value) => {
      const off = loadGate(value);
      expect(off.ACCEPTS_TEST_LICENSES).toBe(false);
      expect(off.acceptedLicensePublicKeys({ LICENSO_PUBLIC_KEY: 'prod' })).toEqual({ production: 'prod' });
    });
  });

  describe('apps/api/webpack.config.js', () => {
    type Plugin = { constructor: { name: string }; definitions?: Record<string, string> };
    type Config = (env?: Record<string, unknown>) => { output: { clean?: unknown }; plugins: Plugin[] };
    // NxAppWebpackPlugin reads the running Nx task; set it so the config also loads outside `nx test`.
    const nxTask = { NX_TASK_TARGET_PROJECT: 'api', NX_TASK_TARGET_TARGET: 'build' };
    let config: Config;
    const saved: Record<string, string | undefined> = {};
    beforeAll(() => {
      for (const [name, value] of Object.entries(nxTask)) {
        saved[name] = process.env[name];
        process.env[name] = process.env[name] ?? value;
      }
      config = require('../../webpack.config.js') as Config;
    });
    afterAll(() => {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
    });

    const gateOf = (env: Record<string, unknown>) =>
      config(env).plugins.find((plugin) => plugin.definitions && '__ATTRACCESS_TEST_LICENSES__' in plugin.definitions)
        ?.definitions?.__ATTRACCESS_TEST_LICENSES__;
    const ignoresKey = (env: Record<string, unknown>) =>
      config(env).plugins.some((plugin) => plugin.constructor.name === 'IgnorePlugin');

    it('turns the gate on only for --env=testLicenses, and keeps the TEST key out of every other build', () => {
      expect([gateOf({}), ignoresKey({})]).toEqual(['false', true]);
      expect([gateOf({ testLicenses: 'true' }), ignoresKey({ testLicenses: 'true' })]).toEqual(['false', true]);
      expect([gateOf({ testLicenses: true }), ignoresKey({ testLicenses: true })]).toEqual(['true', false]);
    });

    it('cleans dist/apps/api in every build (but asyncapi.json), so a production build keeps no development file', () => {
      for (const env of [{}, { testLicenses: true }]) {
        expect(config(env).output.clean).toEqual({ keep: expect.any(RegExp) });
        const { keep } = config(env).output.clean as { keep: RegExp };
        expect([keep.test('asyncapi.json'), keep.test('main.js.map'), keep.test('main.js')]).toEqual([
          true,
          false,
          false,
        ]);
      }
    });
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
