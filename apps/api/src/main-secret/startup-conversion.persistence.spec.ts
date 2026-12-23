import { ConfigService } from '@nestjs/config';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from 'pg';
import { KEY_CHECK_SETTING, readKeyCheck } from '../../scripts/lib/convert-secrets.mjs';
import {
  createMainSecret,
  encryptToken,
  matchesKeyCheck,
  readMainSecret,
  readPreviousSecrets,
  rememberPreviousSecret,
  replaceMainSecret,
  sessionSecretKeyring,
} from '../../scripts/lib/main-secret.mjs';
import { migrateDatabaseAtStartup } from '../database/postgres/postgres-startup-migrations';
import { EncryptionService } from '../encryption/encryption.service';
import { createTestDatabaseLocation, type TestDatabaseLocation } from '../test-utils/test-database';
import { REMOVED_VARIABLES } from './moved-variables';

const OLD_SECRET = 'the session secret of the earlier version';
const pluginIdOf = (name: string) => createHash('sha256').update(name).digest('base64url').slice(0, 21);

describe('the main secret at startup', () => {
  const savedEnv = { ...process.env };
  let database: TestDatabaseLocation;
  let client: Client;
  let storage: string;
  const secrets = () => join(storage, 'secrets');

  beforeEach(async () => {
    database = await createTestDatabaseLocation();
    client = new Client({ connectionString: database.location });
    client.on('error', () => undefined);
    await client.connect();
    storage = mkdtempSync(join(tmpdir(), 'main-secret-'));
    for (const name of [
      ...REMOVED_VARIABLES,
      'VITE_ATTRACCESS_URL',
      'SKIP_DATABASE_MIGRATIONS',
      'MAIN_SECRET_DIR',
      'ATTRACCESS_BASE_DOMAIN',
      'ATTRACCESS_LEFTOVER_VARIABLES',
      'SERVICE_URL_ATTRACCESS',
    ]) {
      delete process.env[name];
    }
    process.env.DATABASE_URL = database.location;
    process.env.STORAGE_ROOT = storage;
    process.env.PLUGIN_DIR = join(storage, 'plugins');
  });

  afterEach(async () => {
    await client.end();
    await database.remove();
    rmSync(storage, { recursive: true, force: true });
    process.env = { ...savedEnv };
  });

  const old = sessionSecretKeyring(OLD_SECRET);
  const setting = async (parent: string, key: string): Promise<string | null> =>
    (await client.query('SELECT value FROM setting WHERE parent = $1 AND key = $2', [parent, key])).rows[0]?.value ??
    null;
  const store = (parent: string, key: string, value: string) =>
    client.query('INSERT INTO setting (parent, key, value) VALUES ($1, $2, $3)', [parent, key, value]);
  const reader = () => {
    const secret = readMainSecret(secrets());
    if (!secret) throw new Error('no main secret');
    return new EncryptionService(new ConfigService({ app: { MAIN_SECRET: secret } }));
  };

  /** What an installation of an earlier version holds: credentials of the core, of plugins, and hashed tokens. */
  async function earlierInstallation(): Promise<void> {
    await client.query(`INSERT INTO "user" (username, email, "passwordResetToken") VALUES ('a', 'a@example.com', 'h')`);
    await store('app', 'license_keys', encryptToken(old.content, '["key"]'));
    await store('smtp', 'pass', encryptToken(old.content, 'geheim äöü'));
    await store('nested', 'json', JSON.stringify({ a: [encryptToken(old.content, 'inner')], text: 'v1.short' }));
    await client.query(`CREATE TABLE plugin_removed_things ("id" serial PRIMARY KEY, "data" jsonb, "secret" text)`);
    await client.query('INSERT INTO plugin_removed_things (data, secret) VALUES ($1, $2)', [
      JSON.stringify({ password: `encrypted:v1:${encryptToken(old.plugin(pluginIdOf('wago')), 'plc')}` }),
      encryptToken(old.plugin('legacy-id'), 'old plugin value'),
    ]);
    await client.query(
      `INSERT INTO plugin_data_record ("pluginName", "legacyPluginIds") VALUES ('gone', '["legacy-id"]')`,
    );
    await client.query(`INSERT INTO api_token ("userId", name, "tokenHash") VALUES (1, 't', 'hash')`);
    await client.query(`INSERT INTO session (token, "userId", "expiresAt", "ssoContext") VALUES ('s', 1, now(), $1)`, [
      JSON.stringify({ idToken: encryptToken(sessionSecretKeyring('an even older secret').content, 'dead') }),
    ]);
  }

  const contents = async () =>
    JSON.stringify([
      (await client.query('SELECT * FROM setting ORDER BY id')).rows,
      (await client.query('SELECT * FROM api_token')).rows,
      (await client.query('SELECT * FROM session')).rows,
      existsSync(join(secrets(), 'main-secret')),
    ]);

  it('creates the secret of a new installation once, readable by its owner only', async () => {
    await migrateDatabaseAtStartup();
    const secret = readMainSecret(secrets());
    expect(secret).toHaveLength(43);
    expect(statSync(join(secrets(), 'main-secret')).mode & 0o777).toBe(0o600);
    expect(statSync(secrets()).mode & 0o777).toBe(0o700);
    expect(matchesKeyCheck(secret as string, (await readKeyCheck(client)) as string)).toBe(true);
    // Nobody has decided about the license server yet.
    expect(await setting('server', 'license_server_enabled')).toBeNull();

    await migrateDatabaseAtStartup();
    expect(readMainSecret(secrets())).toBe(secret);
  });

  it('moves every credential of an earlier installation and ends what cannot be moved', async () => {
    await earlierInstallation();
    process.env.AUTH_SESSION_SECRET = ` ${OLD_SECRET} `;
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('AUTH_SESSION_SECRET');

    delete process.env.AUTH_SESSION_SECRET;
    await migrateDatabaseAtStartup();
    const encryption = reader();
    expect(encryption.decrypt((await setting('app', 'license_keys')) as string)).toBe('["key"]');
    expect(encryption.decrypt((await setting('smtp', 'pass')) as string)).toBe('geheim äöü');
    const nested = JSON.parse((await setting('nested', 'json')) as string);
    expect(encryption.decrypt(nested.a[0])).toBe('inner');
    expect(nested.text).toBe('v1.short');
    const [plugin] = (await client.query('SELECT * FROM plugin_removed_things')).rows;
    expect(plugin.data.password).toMatch(/^encrypted:v1:v1\./);
    expect(encryption.decryptForPlugin(pluginIdOf('wago'), plugin.data.password.slice('encrypted:v1:'.length))).toBe(
      'plc',
    );
    expect(encryption.decryptForPlugin('legacy-id', plugin.secret)).toBe('old plugin value');
    expect((await client.query('SELECT "revokedAt" FROM api_token')).rows[0].revokedAt).not.toBeNull();
    expect((await client.query('SELECT * FROM session')).rows).toEqual([]);
    expect((await client.query('SELECT "passwordResetToken" FROM "user"')).rows[0].passwordResetToken).toBeNull();
    expect(readPreviousSecrets(secrets())).toEqual([{ kind: 'session-secret', secret: OLD_SECRET }]);
    // It connected to the license server without a setting: it still does.
    expect(await setting('server', 'license_server_enabled')).toBe('true');
    expect(await setting('server', 'telemetry_enabled')).toBe('true');
  });

  it('changes nothing without the old secret, with a wrong one, and with a damaged value', async () => {
    await earlierInstallation();
    let before = await contents();
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('which is not set');
    process.env.AUTH_SESSION_SECRET = 'wrong';
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('is not the secret this database was written with');
    expect(await contents()).toBe(before);

    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    const damaged = encryptToken(sessionSecretKeyring('another').content, 'x');
    await store('mqtt', 'broken', damaged);
    before = await contents();
    const failure = await migrateDatabaseAtStartup().catch((error: Error) => error.message);
    expect(failure).toMatch(/setting\.value \(id \d+\)/);
    // The secret is right for the rest, so the message must not ask for another one.
    expect(failure).toContain('opens the stored data, but not all of it');
    expect(failure).not.toContain(damaged);
    expect(failure).not.toContain(OLD_SECRET);
    expect(await contents()).toBe(before);
  });

  it('converts once when two instances start together', async () => {
    await earlierInstallation();
    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    const results = await Promise.allSettled([migrateDatabaseAtStartup(), migrateDatabaseAtStartup()]);
    for (const result of results) expect((result as PromiseRejectedResult).reason.name).toBe('RemovedVariablesError');
    expect(reader().decrypt((await setting('smtp', 'pass')) as string)).toBe('geheim äöü');
  });

  it('copies the moved variables, keeps opt-outs, and names every leftover in one message', async () => {
    await earlierInstallation();
    await store('app', 'backend_url', 'https://settings.example');
    Object.assign(process.env, {
      AUTH_SESSION_SECRET: OLD_SECRET,
      ATTRACCESS_URL: 'https://old.example/path',
      ATTRACCESS_PUBLIC_INTERNET_URL: 'https://public.example',
      ATTRACCESS_FRONTEND_URL: 'https://app.example',
      ATTRACCESS_TRUSTED_ORIGINS: 'https://one.example, nonsense, https://two.example/',
      TRUST_PROXY: ' loopback, 10.0.0.0/8 ',
      SESSION_COOKIE_MAX_AGE: '3600000',
      MAX_FILE_SIZE_BYTES: '209715200',
      CACHE_MAX_AGE_DAYS: '1.5',
      MCP_OAUTH_CLIENTS: '[{"client_id":"x","redirect_uris":["https://x.example/cb"]}]',
      LICENSE_SERVER_ENABLED: 'false',
      TELEMETRY_ENABLED: 'off',
    });
    const error = await migrateDatabaseAtStartup().catch((failure) => failure);
    expect(error.variables).toEqual([...REMOVED_VARIABLES]);
    expect(await setting('app', 'backend_url')).toBe('https://settings.example');
    expect(await setting('app', 'public_internet_url')).toBe('https://public.example');
    expect(await setting('server', 'frontend_url')).toBe('https://app.example');
    expect(JSON.parse((await setting('server', 'trusted_origins')) as string)).toEqual([
      'https://one.example',
      'https://two.example',
      'https://old.example',
    ]);
    expect(await setting('server', 'trust_proxy')).toBe('loopback, 10.0.0.0/8');
    expect(await setting('server', 'session_cookie_max_age_ms')).toBe('3600000');
    expect(await setting('server', 'max_file_size_bytes')).toBe('209715200');
    expect(await setting('server', 'image_cache_max_age_days')).toBe('1.5');
    expect(await setting('server', 'mcp_oauth_clients')).toContain('client_id');
    expect(await setting('server', 'license_server_enabled')).toBe('false');
    expect(await setting('server', 'telemetry_enabled')).toBe('false');

    // Emptied variables count as deleted.
    for (const name of REMOVED_VARIABLES) process.env[name] = '';
    await migrateDatabaseAtStartup();
  });

  it('refuses a value earlier versions refused, before anything changes', async () => {
    await earlierInstallation();
    const before = await contents();
    Object.assign(process.env, { AUTH_SESSION_SECRET: OLD_SECRET, LICENSE_SERVER_ENABLED: 'maybe' });
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('LICENSE_SERVER_ENABLED');
    expect(await contents()).toBe(before);
  });

  it('stops a new installation that still sets a removed variable', async () => {
    process.env.TRUST_PROXY = '1';
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('TRUST_PROXY');
    delete process.env.TRUST_PROXY;
    await migrateDatabaseAtStartup();
    expect(await setting('server', 'trust_proxy')).toBe('1');
  });

  it('names leftover variables of the other balena services in the same message', async () => {
    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    process.env.ATTRACCESS_LEFTOVER_VARIABLES = 'POSTGRES_PASSWORD,CONFIG_UI_PASSWORD';
    await expect(migrateDatabaseAtStartup()).rejects.toMatchObject({
      variables: ['AUTH_SESSION_SECRET', 'POSTGRES_PASSWORD', 'CONFIG_UI_PASSWORD'],
    });
  });

  it('uses the base domain of a device as the address while Settings has none', async () => {
    process.env.ATTRACCESS_BASE_DOMAIN = 'Makerspace.example.org';
    await migrateDatabaseAtStartup();
    expect(await setting('app', 'backend_url')).toBe('https://makerspace.example.org');
    expect(await setting('server', 'trust_proxy')).toBe('1');

    await client.query(
      `UPDATE setting SET value = 'https://other.example.org' WHERE parent = 'app' AND key = 'backend_url'`,
    );
    await migrateDatabaseAtStartup();
    expect(await setting('app', 'backend_url')).toBe('https://other.example.org');
  });

  it('takes the address of a Coolify service when ATTRACCESS_URL is not set', async () => {
    await earlierInstallation();
    await store('app', 'backend_url', 'https://settings.example');
    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    process.env.SERVICE_URL_ATTRACCESS = 'https://coolify.example,https://second.example';
    await expect(migrateDatabaseAtStartup()).rejects.toMatchObject({ variables: ['AUTH_SESSION_SECRET'] });
    expect(await setting('app', 'backend_url')).toBe('https://settings.example');
    expect(JSON.parse((await setting('server', 'trusted_origins')) as string)).toEqual(['https://coolify.example']);
  });

  it('does not change the trusted proxies of an existing installation for a base domain', async () => {
    await earlierInstallation();
    process.env.ATTRACCESS_BASE_DOMAIN = 'makerspace.example.org';
    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('AUTH_SESSION_SECRET');
    expect(await setting('app', 'backend_url')).toBe('https://makerspace.example.org');
    expect(await setting('server', 'trust_proxy')).toBeNull();
  });

  it('converts a restored earlier backup again without any variable, opt-outs included', async () => {
    await earlierInstallation();
    Object.assign(process.env, { AUTH_SESSION_SECRET: OLD_SECRET, LICENSE_SERVER_ENABLED: 'false' });
    await expect(migrateDatabaseAtStartup()).rejects.toThrow();
    const secret = readMainSecret(secrets());

    await client.query('TRUNCATE "user", setting, plugin_removed_things, plugin_data_record RESTART IDENTITY CASCADE');
    await client.query('DROP TABLE plugin_removed_things');
    await earlierInstallation();
    delete process.env.AUTH_SESSION_SECRET;
    delete process.env.LICENSE_SERVER_ENABLED;
    await migrateDatabaseAtStartup();
    expect(readMainSecret(secrets())).toBe(secret);
    expect(reader().decrypt((await setting('smtp', 'pass')) as string)).toBe('geheim äöü');
    expect(await setting('server', 'license_server_enabled')).toBe('false');
  });

  it('never replaces a lost, wrong or damaged main secret', async () => {
    await migrateDatabaseAtStartup();
    const secret = readMainSecret(secrets()) as string;
    rmSync(secrets(), { recursive: true });
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('is missing');
    expect(existsSync(secrets())).toBe(false);

    replaceMainSecret(secrets(), createMainSecret());
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('does not belong to this database');
    writeFileSync(join(secrets(), 'main-secret'), 'cut off');
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('damaged');
    expect(readFileSync(join(secrets(), 'main-secret'), 'utf8')).toBe('cut off');

    replaceMainSecret(secrets(), secret);
    await migrateDatabaseAtStartup();
  });

  it('finishes a change of the main secret that was interrupted before the database followed', async () => {
    await earlierInstallation();
    process.env.AUTH_SESSION_SECRET = OLD_SECRET;
    await expect(migrateDatabaseAtStartup()).rejects.toThrow();
    delete process.env.AUTH_SESSION_SECRET;
    rememberPreviousSecret(secrets(), { kind: 'main', secret: readMainSecret(secrets()) as string });
    replaceMainSecret(secrets(), createMainSecret());
    await migrateDatabaseAtStartup();
    expect(reader().decrypt((await setting('smtp', 'pass')) as string)).toBe('geheim äöü');
  });

  it('only checks the secret in an instance that does not migrate', async () => {
    process.env.SKIP_DATABASE_MIGRATIONS = 'true';
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('has no main secret yet');
    expect(existsSync(secrets())).toBe(false);
    process.env.SKIP_DATABASE_MIGRATIONS = 'false';
    await migrateDatabaseAtStartup();
    process.env.SKIP_DATABASE_MIGRATIONS = 'true';
    await migrateDatabaseAtStartup();
    await client.query('UPDATE setting SET value = $1 WHERE key = $2', ['other', KEY_CHECK_SETTING.key]);
    await expect(migrateDatabaseAtStartup()).rejects.toThrow('does not belong to this database');
  });
});
