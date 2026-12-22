import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { verifyLicense } from '@licenso/client';
import { buildLicensoDeviceId } from '../../libs/license-server-protocol/src/device-id.ts';
import { APP_KEYS, APP_PARENT } from '../../apps/api/src/settings/constants.ts';
import {
  APP_URL_SETTING,
  applyDevelopmentLicense,
  CORE_LICENSE_MODULES,
  DEFAULT_LICENSE_LIFETIME_SECONDS,
  describeLicense,
  DEVELOPMENT_LICENSE_SETTING,
  isLicenseFlag,
  knownLicenseModules,
  looksLikeLicenseFlag,
  OTHER_LICENSE_KEY_SETTINGS,
  type LicenseDatabase,
  licensoDeviceId,
  main,
  parseDuration,
  parseLicenseFlags,
  resolveModules,
  signDevelopmentLicense,
} from './dev-license.mts';

const root = join(import.meta.dirname, '..', '..');
const TEST_PUBLIC_KEY = readFileSync(
  join(root, 'apps/api/src/license/test-only-worthless-license-public-key.ts'),
  'utf8',
).match(/TEST_ONLY_WORTHLESS_LICENSE_PUBLIC_KEY = '([^']+)'/)?.[1] as string;

describe('license flags', () => {
  it('recognises only the --license* flags', () => {
    for (const flag of [
      '--license=all',
      '--license',
      '--license-users=2',
      '--license-resources=3',
      '--license-expires-in=2m',
    ])
      expect(isLicenseFlag(flag)).toBe(true);
    for (const flag of ['--licenses=all', '--license-foo=1', '--with-plugin=wago', 'license=all'])
      expect(isLicenseFlag(flag)).toBe(false);
  });

  it('keeps the stored TEST key without --license', () => {
    expect(parseLicenseFlags([])).toBeUndefined();
  });

  it('parses presets, module lists, limits and the lifetime; the last value of a repeated flag counts', () => {
    expect(parseLicenseFlags(['--license=all'])).toEqual({ preset: 'all', modules: [] });
    expect(parseLicenseFlags(['--license=none'])).toEqual({ preset: 'none', modules: [] });
    expect(parseLicenseFlags(['--license=expired', '--license-users=3'])).toEqual({
      preset: 'expired',
      modules: [],
      users: 3,
    });
    expect(
      parseLicenseFlags([
        '--license=wago, billing,wago',
        '--license-users=5',
        '--license-resources=10',
        '--license-expires-in=1h',
        '--license-expires-in=2m',
      ]),
    ).toEqual({ preset: 'modules', modules: ['billing', 'wago'], users: 5, resources: 10, expiresInSeconds: 120 });
  });

  it.each([
    [['--license'], '--license needs a value'],
    [['--license='], '--license needs a value'],
    [['--license-users'], '--license-users needs a value'],
    [['--license=a,,b'], 'empty module name'],
    [['--license-users=2'], 'needs --license'],
    [['--license-expires-in=2m', '--license-resources=1'], 'need --license'],
    [['--license=none', '--license-users=2'], 'cannot apply'],
    [['--license=expired', '--license-expires-in=2m'], 'already expired'],
    [['--license=all', '--license-users=0'], 'positive whole number'],
    [['--license=all', '--license-resources=-1'], 'positive whole number'],
    [['--license=all', '--license-users=1.5'], 'positive whole number'],
    [['--license=all', '--license-expires-in=0'], 'positive duration'],
    [['--license=all', '--license-expires-in=2w'], 'positive duration'],
    [['--license=all', '--license-expires-in=3651d'], 'at most 3650d'],
    [['--license=all', '--license-expires-in=100000000d'], 'at most 3650d'],
  ])('rejects %j', (flags, message) => {
    expect(() => parseLicenseFlags(flags)).toThrow(message);
  });

  it('reads durations in seconds, minutes, hours and days', () => {
    expect([
      parseDuration('90'),
      parseDuration('90s'),
      parseDuration('2m'),
      parseDuration('3h'),
      parseDuration('30d'),
    ]).toEqual([90, 90, 120, 3 * 3600, DEFAULT_LICENSE_LIFETIME_SECONDS]);
  });
});

describe('license modules', () => {
  it('lists the core modules as the API declares them', () => {
    const source = readFileSync(join(root, 'apps/api/src/license/license.service.ts'), 'utf8');
    const declared = source.match(/export enum LicenseModuleType \{([^}]*)\}/)?.[1] ?? '';
    expect([...declared.matchAll(/= '([^']+)'/g)].map((match) => match[1]).sort()).toEqual(
      [...CORE_LICENSE_MODULES].sort(),
    );
  });

  it('adds the modules plugins declare and skips unreadable manifests', () => {
    const workspace = mkdtempSync(join(tmpdir(), 'dev-license-'));
    try {
      const plugin = (name: string, manifest: string) => {
        mkdirSync(join(workspace, 'apps', 'plugins', name), { recursive: true });
        writeFileSync(join(workspace, 'apps', 'plugins', name, 'package.json'), manifest);
      };
      plugin('wago', JSON.stringify({ attraccess: { license: { required: true, modules: ['wago', ''] } } }));
      plugin('plain', JSON.stringify({ name: 'plain' }));
      plugin('broken', '{');
      mkdirSync(join(workspace, 'apps', 'plugins', 'empty'));
      expect(knownLicenseModules(workspace)).toEqual([...CORE_LICENSE_MODULES, 'wago'].sort());
    } finally {
      rmSync(workspace, { recursive: true, force: true });
    }
    expect(knownLicenseModules(root)).toEqual(expect.arrayContaining(['reservations', 'wago', 'billing']));
  });

  it('grants all known modules, none, or exactly the named ones, and names the known ones for a typo', () => {
    const known = ['billing', 'sso', 'wago'];
    expect(resolveModules({ preset: 'all', modules: [] }, known)).toEqual(known);
    expect(resolveModules({ preset: 'expired', modules: [] }, known)).toEqual(known);
    expect(resolveModules({ preset: 'none', modules: [] }, known)).toEqual([]);
    expect(resolveModules({ preset: 'modules', modules: ['wago'] }, known)).toEqual(['wago']);
    expect(() => resolveModules({ preset: 'modules', modules: ['wago', 'nope'] }, known)).toThrow(
      'Unknown license module: nope. Known modules: billing, sso, wago.',
    );
  });
});

describe('settings', () => {
  it('uses the setting names the API reads', () => {
    expect(DEVELOPMENT_LICENSE_SETTING).toEqual({ parent: APP_PARENT, key: APP_KEYS.developmentLicenseKeys });
    expect(APP_URL_SETTING).toEqual({ parent: APP_PARENT, key: APP_KEYS.url });
    expect(OTHER_LICENSE_KEY_SETTINGS).toEqual([
      APP_KEYS.licenseKeys,
      APP_KEYS.licenseKey,
      APP_KEYS.managedLicenseKeys,
    ]);
  });

  it('tells misspelt license flags from other arguments', () => {
    expect(['--licence=all', '--license-user=2', '--license-expires=2m'].map(looksLikeLicenseFlag)).toEqual([
      true,
      true,
      true,
    ]);
    expect(['--licence=all', '--license-user=2'].map(isLicenseFlag)).toEqual([false, false]);
    expect(looksLikeLicenseFlag('--with-plugin=wago')).toBe(false);
  });
});

describe('signing', () => {
  it('derives the device id as the API does', () => {
    for (const url of [null, '', 'http://localhost:3000', 'https://att.example.com/base'])
      expect(licensoDeviceId(url)).toBe(buildLicensoDeviceId(url));
  });

  it('signs a key the TEST public key verifies, for the app URL, with the modules and limits asked for', async () => {
    const license = await signDevelopmentLicense(
      { preset: 'modules', modules: ['billing'], users: 2, resources: 4, expiresInSeconds: 120 },
      ['billing'],
      'http://localhost:3000',
      new Date(1_700_000_000_000),
    );
    const verified = await verifyLicense(license.token, TEST_PUBLIC_KEY, 'localhost:3000');
    expect(verified.valid).toBe(true);
    expect(verified.payload?.cfg).toEqual({
      deviceIdentifier: 'localhost:3000',
      modules: { billing: true },
      usageLimits: { users: 2, resources: 4 },
      lid: 'dev-test-1700000000000',
    });
    expect(Math.abs(license.expiresAt.getTime() - (Date.now() + 120_000))).toBeLessThan(5_000);
    expect(describeLicense(license)).toBe(
      `Development license (TEST key, development builds only): modules billing; limits users 2, resources 4; ` +
        `expires ${license.expiresAt.toISOString()}; device id localhost:3000.`,
    );
  });

  it('signs an expired key for --license=expired and a 30-day key by default', async () => {
    const expired = await signDevelopmentLicense({ preset: 'expired', modules: [] }, ['wago'], null);
    expect(await verifyLicense(expired.token, TEST_PUBLIC_KEY, 'unknown')).toMatchObject({
      valid: false,
      reason: 'Expired',
    });
    expect(expired.expiresAt.getTime()).toBeLessThan(Date.now());
    const fresh = await signDevelopmentLicense({ preset: 'all', modules: [] }, [], null);
    expect(describeLicense(fresh)).toContain('modules none; limits unlimited');
    expect(fresh.expiresAt.getTime() - Date.now()).toBeGreaterThan((DEFAULT_LICENSE_LIFETIME_SECONDS - 60) * 1000);
  });
});

/** The settings table in memory. */
function memoryDatabase(rows: Record<string, string> = {}, hasTable = true) {
  const values = new Map(Object.entries(rows));
  const database: LicenseDatabase & { values: Map<string, string>; closed: number } = {
    values,
    closed: 0,
    hasSettingsTable: async () => hasTable,
    readSetting: async (parent, key) => values.get(`${parent}/${key}`) ?? null,
    existingSettings: async (parent, keys) => keys.filter((key) => values.has(`${parent}/${key}`)),
    writeSetting: async (parent, key, value) => {
      if (value === null) values.delete(`${parent}/${key}`);
      else values.set(`${parent}/${key}`, value);
    },
    close: async () => {
      database.closed++;
    },
  };
  return database;
}

describe('storing the TEST key', () => {
  const slot = `${DEVELOPMENT_LICENSE_SETTING.parent}/${DEVELOPMENT_LICENSE_SETTING.key}`;
  let lines: string[];
  const options = (database: LicenseDatabase, extra = {}) => ({
    workspaceRoot: root,
    env: { DATABASE_URL: 'postgres://localhost/test' },
    log: (line: string) => lines.push(line),
    openDatabase: async () => database,
    ...extra,
  });
  beforeEach(() => {
    lines = [];
  });

  it('replaces the previous TEST key only, bound to the stored app URL, and notes other stored keys', async () => {
    const database = memoryDatabase({
      [slot]: JSON.stringify(['old']),
      'app/backend_url': 'https://att.example.com',
      'app/license_keys': 'encrypted manual keys',
      'app/managed_license_keys': 'encrypted managed keys',
    });
    await applyDevelopmentLicense({ preset: 'modules', modules: ['wago'], users: 2 }, options(database));

    const [token, ...rest] = JSON.parse(database.values.get(slot) as string);
    expect(rest).toEqual([]);
    expect(await verifyLicense(token, TEST_PUBLIC_KEY, 'att.example.com')).toMatchObject({ valid: true });
    expect(database.values.get('app/license_keys')).toBe('encrypted manual keys');
    expect(database.values.get('app/managed_license_keys')).toBe('encrypted managed keys');
    expect(lines[0]).toMatch(/^Development license .*modules wago; limits users 2;.*device id att\.example\.com\.$/);
    expect(lines).toContain(
      'Note: this database also has manual or managed license key settings; any valid key there still applies.',
    );
    expect(lines.some((line) => line.includes('device id "unknown"'))).toBe(false);
    expect(database.closed).toBe(1);
  });

  it('warns that a key signed before the app URL is stored stops matching once it is', async () => {
    await applyDevelopmentLicense({ preset: 'all', modules: [] }, options(memoryDatabase()));
    expect(lines[0]).toMatch(/device id unknown\.$/);
    expect(lines[1]).toContain('bound to device id "unknown"');
  });

  it('removes the TEST key with --license=none', async () => {
    const database = memoryDatabase({ [slot]: JSON.stringify(['old']) });
    await applyDevelopmentLicense({ preset: 'none', modules: [] }, options(database));
    expect(database.values.has(slot)).toBe(false);
    expect(lines).toEqual(['Development license: none (no TEST key stored).']);
  });

  it('warns that the API will refuse to start with only an expired TEST key', async () => {
    await applyDevelopmentLicense({ preset: 'expired', modules: [] }, options(memoryDatabase()));
    expect(lines[2]).toContain('the API will refuse to start, as a production instance with only an expired key does');
    lines = [];
    await applyDevelopmentLicense(
      { preset: 'expired', modules: [] },
      options(memoryDatabase({ 'app/license_key': 'x' })),
    );
    expect(lines[2]).toContain('starts only if another stored key is valid');
  });

  it('checks module names before it opens the database', async () => {
    const openDatabase = vi.fn();
    await expect(
      applyDevelopmentLicense({ preset: 'modules', modules: ['nope'] }, { ...options(memoryDatabase()), openDatabase }),
    ).rejects.toThrow('Unknown license module: nope');
    expect(openDatabase).not.toHaveBeenCalled();
  });

  it('runs the core migrations when the settings table is missing, then stores the key', async () => {
    const before = memoryDatabase({}, false);
    const after = memoryDatabase();
    const openDatabase = vi.fn().mockResolvedValueOnce(before).mockResolvedValueOnce(after);
    const runMigrations = vi.fn().mockReturnValue(true);
    await applyDevelopmentLicense({ preset: 'all', modules: [] }, { ...options(before), openDatabase, runMigrations });
    expect(runMigrations).toHaveBeenCalledWith(expect.objectContaining({ DATABASE_URL: 'postgres://localhost/test' }));
    expect(after.values.has(slot)).toBe(true);
    expect([before.closed, after.closed]).toEqual([1, 1]);
  });

  it('never writes into a database without a settings table', async () => {
    const database = memoryDatabase({}, false);
    await expect(
      applyDevelopmentLicense({ preset: 'all', modules: [] }, { ...options(database), runMigrations: () => false }),
    ).rejects.toThrow('The core migrations failed');
    const stillMissing = memoryDatabase({}, false);
    await expect(
      applyDevelopmentLicense(
        { preset: 'all', modules: [] },
        { ...options(stillMissing), openDatabase: async () => stillMissing, runMigrations: () => true },
      ),
    ).rejects.toThrow('still has no settings table');
    expect(stillMissing.values.size).toBe(0);
  });
});

describe('pnpm dev:license', () => {
  afterEach(() => vi.restoreAllMocks());

  it('takes only --license* flags and needs --license', async () => {
    await expect(main(['--with-plugin=wago'])).rejects.toThrow('Unknown argument: --with-plugin=wago');
    await expect(main([])).rejects.toThrow('Nothing to do');
    await expect(main(['--license=nope'])).rejects.toThrow('Unknown license module: nope');
  });
});
