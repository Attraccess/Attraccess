import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppConfigType } from '../config/app.config';
import { EncryptionService } from '../encryption/encryption.service';
import { evaluateStartupLicense } from '../plugin-system/license/startup-license';
import { PluginService } from '../plugin-system/plugin.service';
import { APP_KEYS, APP_PARENT } from '../settings/constants';
import type { StandaloneSettingsRows } from '../settings/settings-rows.port';
import { SettingsStoreService } from '../settings/settings-store.service';
import { LicenseService } from './license.service';
import { TEST_LICENSES_BUILD_WARNING } from './test-licenses.gate';

// A development build: DefinePlugin replaces the gate constant at build time. Jest has no DefinePlugin, so the global
// the gate reads is set before the real gate module loads (this factory runs on its first import), and the real gated
// branch, with its `require` of the TEST key, runs.
jest.mock('./test-licenses.gate', () => {
  (globalThis as { __ATTRACCESS_TEST_LICENSES__?: boolean }).__ATTRACCESS_TEST_LICENSES__ = true;
  return jest.requireActual('./test-licenses.gate');
});

const TEST_SEED = readFileSync(
  join(__dirname, '../../../../scripts/dev/test-license/test-only-worthless-license-seed.mjs'),
  'utf8',
).match(/TEST_ONLY_WORTHLESS_LICENSE_SEED = '([^']+)'/)?.[1] as string;

const URL = 'https://att.example.com';

async function licenseKey(
  seed: string,
  modules: Record<string, boolean>,
  lifetimeSeconds = 3600,
  deviceIdentifier = 'att.example.com',
) {
  const { createLicense } = await import('@licenso/manager');
  return createLicense(
    { deviceIdentifier, modules, usageLimits: { users: 2 }, lid: 'lid' },
    { privateKeyBytes: Buffer.from(seed, 'base64url'), lifetimeSeconds },
  );
}

describe('a development build with TEST keys from `pnpm serve --license`', () => {
  const { privateKey, publicKey } = generateKeyPairSync('ed25519');
  const production = {
    seed: privateKey.export({ format: 'jwk' }).d as string,
    publicKey: publicKey.export({ format: 'jwk' }).x as string,
  };
  const appConfig = { MAIN_SECRET: 'secret', LICENSO_PUBLIC_KEY: production.publicKey } as AppConfigType;
  let warn: jest.SpyInstance;

  beforeEach(() => {
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  function service(manual: string[], development: string[], managed: string[] = []) {
    const settings = {
      getLicenseKeys: jest.fn().mockResolvedValue(manual),
      getManagedLicenseKeyState: jest.fn().mockResolvedValue({
        instanceId: 'inst',
        version: 1,
        keys: managed.map((key) => ({ lid: 'lid-m', key })),
      }),
      getDevelopmentLicenseKeys: jest.fn().mockResolvedValue(development),
      getDisabledLicenseModules: jest.fn().mockResolvedValue([]),
      getUrl: jest.fn().mockResolvedValue(URL),
    };
    return new LicenseService(new ConfigService({ app: appConfig }), settings as never);
  }

  it('lists the TEST key last, as a development key, and merges it through the normal path', async () => {
    const real = await licenseKey(production.seed, { billing: true });
    const test = await licenseKey(TEST_SEED, { reservations: true, wago: true });
    const licenses = service([real], [test], ['managed-key']);

    const states = await licenses.getLicenseKeyStates();
    expect(states.map(({ source, kind, valid }) => ({ source, kind, valid }))).toEqual([
      { source: 'manual', kind: 'commercial', valid: true },
      { source: 'managed', kind: 'commercial', valid: false },
      { source: 'development', kind: 'development', valid: true },
    ]);
    await expect(licenses.verifyLicense({ modules: ['wago', 'billing'] })).resolves.toMatchObject({ valid: true });
    await expect(licenses.verifyLicense({ modules: ['sso'] })).rejects.toMatchObject({ modules: ['sso'] });
    await expect(licenses.verifyLicense({ usageLimits: { users: 2 } })).rejects.toMatchObject({
      usageLimits: ['users'],
    });
  });

  it('warns at startup that the build accepts TEST keys, and names an active TEST key', async () => {
    await service([], [await licenseKey(TEST_SEED, { wago: true })]).verifyStoredKeysAtStartup();
    expect(warn).toHaveBeenCalledWith(TEST_LICENSES_BUILD_WARNING);
    expect(warn).toHaveBeenCalledWith(
      expect.stringMatching(/^TEST license \w+ is active .*modules wago; limits users 2; expires \S+\.$/),
    );
  });

  it('refuses to start with only an expired TEST key, as a production instance with an expired key does', async () => {
    const expired = await licenseKey(TEST_SEED, { wago: true }, -3600);
    await expect(service([], [expired]).verifyStoredKeysAtStartup()).rejects.toMatchObject({ reason: 'Expired' });
  });

  describe('the public `developmentLicense` flag behind the banner', () => {
    it('is on while a valid TEST key counts, also beside a real key', async () => {
      const test = await licenseKey(TEST_SEED, { wago: true });
      await expect(service([], [test]).usesDevelopmentLicense()).resolves.toBe(true);
      const real = await licenseKey(production.seed, { billing: true });
      await expect(service([real], [test]).usesDevelopmentLicense()).resolves.toBe(true);
    });

    it('is off without a TEST key', async () => {
      const real = await licenseKey(production.seed, { billing: true });
      await expect(service([real], []).usesDevelopmentLicense()).resolves.toBe(false);
      await expect(service([], []).usesDevelopmentLicense()).resolves.toBe(false);
    });

    it('is off for a TEST key that grants nothing: expired, or for another application URL', async () => {
      const expired = await licenseKey(TEST_SEED, { wago: true }, -3600);
      const elsewhere = await licenseKey(TEST_SEED, { wago: true }, 3600, 'other.example.com');
      await expect(service([], [expired]).usesDevelopmentLicense()).resolves.toBe(false);
      await expect(service([], [elsewhere]).usesDevelopmentLicense()).resolves.toBe(false);
    });
  });

  it('counts the TEST key when license-gated plugins are chosen at startup', async () => {
    jest
      .spyOn(PluginService, 'getPlugins')
      .mockReturnValue([{ name: 'wago', license: { modules: ['wago'] } }] as never);
    const values = new Map<string, string>();
    const rows: StandaloneSettingsRows = {
      findValue: async (parent, key) => values.get(`${parent}.${key}`) ?? null,
      upsertValue: async (parent, key, value) => void values.set(`${parent}.${key}`, value),
      remove: async (parent, key) => void values.delete(`${parent}.${key}`),
      close: async () => undefined,
    };
    const store = new SettingsStoreService(rows, new EncryptionService(new ConfigService({ app: appConfig })));
    await store.setPlainSetting(APP_PARENT, APP_KEYS.url, URL);
    await store.setPlainSetting(
      APP_PARENT,
      APP_KEYS.developmentLicenseKeys,
      JSON.stringify([await licenseKey(TEST_SEED, { wago: true })]),
    );

    await expect(evaluateStartupLicense(appConfig, new Logger('test'), undefined, async () => rows)).resolves.toEqual({
      valid: true,
      modules: ['wago'],
    });
  });
});
