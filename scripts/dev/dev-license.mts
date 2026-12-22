// TEST licenses for development and QA: `pnpm serve --license=...` (scripts/dev/dev-serve.mts) and, without starting
// servers, `pnpm dev:license --license=...`.
//
// Signs a license key with the committed, public TEST seed for this checkout's application URL and stores it in the
// plain setting `app/development_license_keys`, replacing the TEST key stored before. Only development builds of the
// API read that setting and accept TEST-signed keys (apps/api/src/license/test-licenses.gate.ts); released images and
// packages never do. Manual and managed keys are never touched. The real verification path runs, so module, usage
// limit and expiry checks behave exactly as with a real key.

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseEnv } from 'node:util';
import { TEST_ONLY_WORTHLESS_LICENSE_SEED } from './test-license/test-only-worthless-license-seed.mjs';
import { resolveDatabaseProvider } from '../../apps/api/scripts/lib/database-provider.mjs';

/** The core modules (`LicenseModuleType` in apps/api/src/license/license.service.ts; dev-license.spec.mts compares). */
export const CORE_LICENSE_MODULES = ['attractap', 'sso', 'billing', 'maintenance', 'scada'];

export const DEFAULT_LICENSE_LIFETIME_SECONDS = 30 * 24 * 60 * 60;

/** `--license=expired`: the key expired this long ago. */
export const EXPIRED_SINCE_SECONDS = 60 * 60;

/** Where the TEST keys are stored (APP_KEYS.developmentLicenseKeys in apps/api/src/settings/constants.ts). */
export const DEVELOPMENT_LICENSE_SETTING = { parent: 'app', key: 'development_license_keys' } as const;

/** The settings that hold manual and managed keys (APP_KEYS in apps/api/src/settings/constants.ts; the spec compares). */
export const OTHER_LICENSE_KEY_SETTINGS = ['license_keys', 'license_key', 'managed_license_keys'];

/** The stored application URL the API binds license keys to (APP_KEYS.url; the spec compares). */
export const APP_URL_SETTING = { parent: 'app', key: 'backend_url' } as const;

/** The longest `--license-expires-in`: ten years, so the expiry stays a valid date. */
export const MAX_LICENSE_LIFETIME_SECONDS = 10 * 365 * 24 * 60 * 60;

export type LicensePreset = 'all' | 'none' | 'expired' | 'modules';

export interface LicenseRequest {
  preset: LicensePreset;
  /** The named modules of `--license=<m1,m2>`; empty for the presets. */
  modules: string[];
  users?: number;
  resources?: number;
  /** `--license-expires-in`; {@link DEFAULT_LICENSE_LIFETIME_SECONDS} when unset. */
  expiresInSeconds?: number;
}

/**
 * The Licenso device id of an application URL, as the API derives it (`buildLicensoDeviceId` in
 * libs/license-server-protocol, which dev-license.spec.mts compares it with). A copy: importing that TypeScript file
 * from here makes Node re-parse it as an ES module with a warning on every launch.
 */
export function licensoDeviceId(appUrl: string | null): string {
  if (!appUrl) return 'unknown';
  return appUrl.replace('https://', '').replace('http://', '');
}

const LICENSE_FLAG = /^--license(?:-users|-resources|-expires-in)?(?:=|$)/;

/** The license flags, for error messages. */
export const LICENSE_FLAG_NAMES = ['--license', '--license-users', '--license-resources', '--license-expires-in'];

/** Whether `arg` is one of the `--license*` flags {@link parseLicenseFlags} reads. */
export function isLicenseFlag(arg: string): boolean {
  return LICENSE_FLAG.test(arg);
}

/** Whether `arg` looks like a license flag (also misspelt, e.g. `--licence=all` or `--license-user=2`). */
export function looksLikeLicenseFlag(arg: string): boolean {
  return /^--licen[cs]e/.test(arg);
}

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 60 * 60, d: 24 * 60 * 60 };

/** `<N>[s|m|h|d]` in seconds; a bare number is seconds. */
export function parseDuration(value: string): number {
  const match = value.match(/^(\d+)([smhd]?)$/);
  const seconds = match ? Number(match[1]) * UNIT_SECONDS[match[2] || 's'] : 0;
  if (!Number.isSafeInteger(seconds) || seconds <= 0 || seconds > MAX_LICENSE_LIFETIME_SECONDS) {
    throw new Error(
      `--license-expires-in needs a positive duration of at most 3650d, such as 90s, 2m, 12h or 30d, not "${value}".`,
    );
  }
  return seconds;
}

function positiveInteger(flag: string, value: string): number {
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error(`${flag} needs a positive whole number, not "${value}".`);
  }
  return Number(value);
}

/**
 * The license `--license*` flags ask for, or undefined without `--license` (the stored TEST key then stays as it is).
 * A flag given twice counts with its last value.
 */
export function parseLicenseFlags(flags: string[]): LicenseRequest | undefined {
  const values = new Map<string, string>();
  for (const flag of flags) {
    const separator = flag.indexOf('=');
    const name = separator === -1 ? flag : flag.slice(0, separator);
    const value = separator === -1 ? '' : flag.slice(separator + 1).trim();
    if (value === '') {
      throw new Error(
        name === '--license'
          ? '--license needs a value: all, none, expired or module names, for example --license=billing,wago'
          : `${name} needs a value, for example ${name}=${name === '--license-expires-in' ? '2m' : '5'}`,
      );
    }
    values.set(name, value);
  }
  const license = values.get('--license');
  const extras = [...values.keys()].filter((name) => name !== '--license');
  if (license === undefined) {
    if (extras.length > 0) {
      throw new Error(`${extras.join(', ')} ${extras.length > 1 ? 'need' : 'needs'} --license (other than none).`);
    }
    return undefined;
  }
  if (license === 'none' && extras.length > 0) {
    throw new Error(`--license=none stores no key, so ${extras.join(', ')} cannot apply.`);
  }
  if (license === 'expired' && values.has('--license-expires-in')) {
    throw new Error(
      '--license=expired is already expired; use --license=all --license-expires-in=<N> for a key that expires later.',
    );
  }

  const request: LicenseRequest = { preset: 'modules', modules: [] };
  if (license === 'all' || license === 'none' || license === 'expired') {
    request.preset = license;
  } else {
    const names = license.split(',').map((name) => name.trim());
    if (names.some((name) => name === '')) {
      throw new Error(`--license=${license} has an empty module name.`);
    }
    request.modules = [...new Set(names)].sort();
  }
  const users = values.get('--license-users');
  if (users !== undefined) request.users = positiveInteger('--license-users', users);
  const resources = values.get('--license-resources');
  if (resources !== undefined) request.resources = positiveInteger('--license-resources', resources);
  const expiresIn = values.get('--license-expires-in');
  if (expiresIn !== undefined) request.expiresInSeconds = parseDuration(expiresIn);
  return request;
}

/** Every module a license can grant: the core modules and those declared by `apps/plugins/<name>/package.json`. */
export function knownLicenseModules(workspaceRoot: string): string[] {
  const modules = new Set(CORE_LICENSE_MODULES);
  const pluginsRoot = join(workspaceRoot, 'apps', 'plugins');
  const plugins = existsSync(pluginsRoot) ? readdirSync(pluginsRoot, { withFileTypes: true }) : [];
  for (const plugin of plugins.filter((entry) => entry.isDirectory())) {
    const manifest = join(pluginsRoot, plugin.name, 'package.json');
    if (!existsSync(manifest)) continue;
    try {
      const declared = JSON.parse(readFileSync(manifest, 'utf8'))?.attraccess?.license?.modules;
      if (Array.isArray(declared)) {
        for (const name of declared) if (typeof name === 'string' && name !== '') modules.add(name);
      }
    } catch {
      // A package.json being edited must not stop the launch; its modules are just not offered.
    }
  }
  return [...modules].sort();
}

/** The modules the key grants; an unknown name is an error that lists the known ones. */
export function resolveModules(request: LicenseRequest, known: string[]): string[] {
  if (request.preset === 'none') return [];
  if (request.preset !== 'modules') return [...known];
  const unknown = request.modules.filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `Unknown license ${unknown.length > 1 ? 'modules' : 'module'}: ${unknown.join(', ')}. ` +
        `Known modules: ${known.join(', ')}.`,
    );
  }
  return request.modules;
}

/** The key's lifetime: past for `expired` (Licenso sets `exp = now + lifetime`), else the requested or default one. */
export function lifetimeSeconds(request: LicenseRequest): number {
  if (request.preset === 'expired') return -EXPIRED_SINCE_SECONDS;
  return request.expiresInSeconds ?? DEFAULT_LICENSE_LIFETIME_SECONDS;
}

export interface SignedDevelopmentLicense {
  token: string;
  lid: string;
  deviceId: string;
  modules: string[];
  usageLimits: Record<string, number>;
  expiresAt: Date;
}

/** Signs a Licenso key with the TEST seed for `appUrl`, the way the API derives its device id. */
export async function signDevelopmentLicense(
  request: LicenseRequest,
  modules: string[],
  appUrl: string | null,
  now: Date = new Date(),
): Promise<SignedDevelopmentLicense> {
  const deviceId = licensoDeviceId(appUrl);
  const usageLimits: Record<string, number> = {};
  if (request.users !== undefined) usageLimits.users = request.users;
  if (request.resources !== undefined) usageLimits.resources = request.resources;
  const lid = `dev-test-${now.getTime()}`;
  const lifetime = lifetimeSeconds(request);
  // ESM-only, loaded the way the specs load it.
  const { createLicense } = await import('@licenso/manager');
  const token = await createLicense(
    {
      deviceIdentifier: deviceId,
      modules: Object.fromEntries(modules.map((name) => [name, true])),
      usageLimits,
      lid,
    },
    { privateKeyBytes: Buffer.from(TEST_ONLY_WORTHLESS_LICENSE_SEED, 'base64url'), lifetimeSeconds: lifetime },
  );
  // Licenso takes `now` itself; the expiry shown is the one it signed, to the second.
  const expiresAt = new Date((Math.floor(Date.now() / 1000) + lifetime) * 1000);
  return { token, lid, deviceId, modules, usageLimits, expiresAt };
}

/** One line for the launcher: what the stored TEST key grants, until when, and for which device id. */
export function describeLicense(license: SignedDevelopmentLicense): string {
  const limits = Object.entries(license.usageLimits).map(([name, value]) => `${name} ${value}`);
  return (
    `Development license (TEST key, development builds only): modules ${license.modules.join(', ') || 'none'}; ` +
    `limits ${limits.join(', ') || 'unlimited'}; expires ${license.expiresAt.toISOString()}; ` +
    `device id ${license.deviceId}.`
  );
}

/** The statements the command needs; the database provider of the operational scripts implements them. */
export interface LicenseDatabase {
  hasSettingsTable(): Promise<boolean>;
  readSetting(parent: string, key: string): Promise<string | null>;
  /** Which of `keys` (under `parent`) have a row. */
  existingSettings(parent: string, keys: string[]): Promise<string[]>;
  writeSetting(parent: string, key: string, value: string | null): Promise<void>;
  close(): Promise<void>;
}

export interface ApplyOptions {
  workspaceRoot: string;
  env: NodeJS.ProcessEnv;
  log: (line: string) => void;
  openDatabase?: (env: NodeJS.ProcessEnv) => Promise<LicenseDatabase>;
  /** Runs the core migrations; true when they succeeded. */
  runMigrations?: (env: NodeJS.ProcessEnv) => boolean;
  /** The time in the key's `lid`; the expiry always counts from the real clock, as Licenso signs it. */
  now?: Date;
}

/**
 * Stores the requested TEST key (or none) in the development slot, replacing what was there. Runs the core migrations
 * first when the settings table does not exist yet, and fails when it still does not: it never writes into nothing.
 */
export async function applyDevelopmentLicense(request: LicenseRequest, options: ApplyOptions): Promise<void> {
  const { workspaceRoot, log } = options;
  const env = withDotenv(workspaceRoot, options.env);
  // Module names are checked before the database is opened, so a typo costs nothing.
  const modules = resolveModules(request, knownLicenseModules(workspaceRoot));
  const open = options.openDatabase ?? openLicenseDatabase;
  let database = await open(env);
  try {
    if (!(await database.hasSettingsTable())) {
      await database.close();
      log('The database has no settings table yet; running the core migrations first.');
      if (!(options.runMigrations ?? runCoreMigrations)(env)) {
        throw new Error('The core migrations failed (see above), so no development license was stored.');
      }
      database = await open(env);
      if (!(await database.hasSettingsTable())) {
        throw new Error(
          'The database still has no settings table after the migrations; no development license was stored.',
        );
      }
    }

    const { parent, key } = DEVELOPMENT_LICENSE_SETTING;
    const others = await database.existingSettings(parent, OTHER_LICENSE_KEY_SETTINGS);
    if (request.preset === 'none') {
      await database.writeSetting(parent, key, null);
      log('Development license: none (no TEST key stored).');
    } else {
      const appUrl = await database.readSetting(APP_URL_SETTING.parent, APP_URL_SETTING.key);
      const license = await signDevelopmentLicense(request, modules, appUrl, options.now);
      await database.writeSetting(parent, key, JSON.stringify([license.token]));
      log(describeLicense(license));
      if (!appUrl) {
        log(
          'Warning: no application URL is stored yet, so the key is bound to device id "unknown". Once the setup ' +
            'stores the URL, the key reads "Issued for another application URL": rerun with --license then.',
        );
      }
      if (request.preset === 'expired') {
        log(
          others.length > 0
            ? 'Warning: this TEST key is expired. The API starts only if another stored key is valid; rerun with another --license otherwise.'
            : 'Warning: this TEST key is expired, so the API will refuse to start, as a production instance with only an expired key does; rerun with another --license (or `pnpm dev:license --license=none`).',
        );
      }
    }
    if (others.length > 0) {
      log('Note: this database also has manual or managed license key settings; any valid key there still applies.');
    }
  } finally {
    await database.close();
  }
}

/** The checkout's .env under the given environment: a variable set in the environment wins. */
function withDotenv(workspaceRoot: string, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const file = join(workspaceRoot, '.env');
  const fromFile = existsSync(file) ? parseEnv(readFileSync(file, 'utf8')) : {};
  return { ...fromFile, ...env };
}

async function openLicenseDatabase(env: NodeJS.ProcessEnv): Promise<LicenseDatabase> {
  const provider = resolveDatabaseProvider(env);
  const db = await provider.open(provider.defaultLocation(env), env);
  return {
    hasSettingsTable: () => provider.hasTable(db, 'setting'),
    readSetting: async (parent, key) =>
      (await provider.get(db, 'SELECT value FROM setting WHERE parent = ? AND key = ?', [parent, key]))?.value ?? null,
    existingSettings: async (parent, keys) =>
      (await provider.all(db, 'SELECT key FROM setting WHERE parent = ?', [parent]))
        .map((row: { key: string }) => row.key)
        .filter((name: string) => keys.includes(name)),
    writeSetting: async (parent, key, value) => {
      if (value === null) {
        await provider.run(db, 'DELETE FROM setting WHERE parent = ? AND key = ?', [parent, key]);
        return;
      }
      await provider.run(
        db,
        'INSERT INTO setting (parent, key, value) VALUES (?, ?, ?) ' +
          'ON CONFLICT (parent, key) DO UPDATE SET value = EXCLUDED.value, "updatedAt" = now()',
        [parent, key, value],
      );
    },
    close: () => provider.close(db),
  };
}

function runCoreMigrations(env: NodeJS.ProcessEnv): boolean {
  const result = spawnSync('pnpm', ['nx', 'run', 'api:migrations-run'], { stdio: 'inherit', env });
  return result.status === 0;
}

/** `pnpm dev:license --license=...`: stores (or with `none` removes) the TEST key without starting any server. */
export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const unknown = argv.filter((arg) => !isLicenseFlag(arg));
  if (unknown.length > 0) {
    throw new Error(`Unknown argument: ${unknown.join(' ')}. Only the --license* flags of pnpm serve apply here.`);
  }
  const request = parseLicenseFlags(argv);
  if (!request) {
    throw new Error('Nothing to do: pass --license=all|none|expired|<modules> (see AGENTS.md).');
  }
  await applyDevelopmentLicense(request, {
    workspaceRoot: process.cwd(),
    env: process.env,
    log: (line) => console.log(line),
  });
  console.log('A running API sees the change within a minute; restart it so license-gated plugins follow.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(`[dev-license] ${error.message}`);
    process.exit(1);
  });
}
