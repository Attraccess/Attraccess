import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { collectPluginIds, matchesKeyCheckOfDatabase, writeKeyCheck } from './lib/convert-secrets.mjs';
import {
  createMainSecret,
  decryptToken,
  encryptToken,
  ensureMainSecret,
  keyCheckOf,
  mainKeyring,
  readMainSecret,
  readPreviousSecrets,
  rememberPreviousSecret,
  replaceMainSecret,
  sessionSecretKeyring,
} from './lib/main-secret.mjs';
import { coverageEnvironment, createTestDatabase, skipWithoutPostgres } from './lib/test-postgres.mjs';
import { changeAtNextStart, changeMainSecret, parseArgs } from './main-secret.mjs';

const opts = { skip: skipWithoutPostgres };
const SCRIPT = fileURLToPath(new URL('./main-secret.mjs', import.meta.url));

async function folder(t) {
  const directory = await mkdtemp(join(tmpdir(), 'main-secret-command-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return join(directory, 'secrets');
}

/** An installation with a card key and an API token. */
async function installation(t) {
  const directory = await folder(t);
  const secret = ensureMainSecret(directory);
  const { db, url, drop } = await createTestDatabase('attraccess_main_secret_test');
  t.after(drop);
  await db.query(
    'CREATE TABLE "setting" ("parent" text, "key" text, "value" text, "updatedAt" timestamptz, UNIQUE ("parent", "key"))',
  );
  await db.query('CREATE TABLE "nfc_card" ("id" integer PRIMARY KEY, "key" text)');
  await db.query('CREATE TABLE "api_token" ("id" integer PRIMARY KEY, "revokedAt" timestamptz)');
  await db.query('INSERT INTO "api_token" VALUES (1, NULL)');
  await db.query('INSERT INTO "nfc_card" VALUES (1, $1)', [encryptToken(mainKeyring(secret).content, 'card key')]);
  await writeKeyCheck(db, secret);
  const card = async () => (await db.query('SELECT "key" FROM "nfc_card"')).rows[0].key;
  return { directory, secret, db, url, card };
}

test('creates one owner-only secret, also when several callers race', async (t) => {
  const directory = await folder(t);
  const secret = ensureMainSecret(directory);
  assert.match(secret, /^[A-Za-z0-9_-]{43}$/);
  assert.equal(ensureMainSecret(directory), secret);
  assert.equal((await stat(join(directory, 'main-secret'))).mode & 0o777, 0o600);
});

test('processes that start together end up with one secret', async (t) => {
  const directory = await folder(t);
  const library = new URL('./lib/main-secret.mjs', import.meta.url).href;
  const script = `const { ensureMainSecret } = await import(${JSON.stringify(library)});
    while (Date.now() < Number(process.argv[2])) {}
    process.stdout.write(ensureMainSecret(process.argv[1]));`;
  const start = String(Date.now() + 1500);
  const secrets = await Promise.all(
    Array.from({ length: 6 }, async () => {
      const args = ['--input-type=module', '-e', script, directory, start];
      const child = spawn(process.execPath, args, { stdio: ['ignore', 'pipe', 'inherit'] });
      let output = '';
      for await (const chunk of child.stdout) output += chunk;
      return output;
    }),
  );
  assert.deepEqual(secrets, Array(6).fill(readMainSecret(directory)));
  assert.deepEqual(await readdir(directory), ['main-secret']);
});

test('still opens what released versions wrote: these keys and this format must never change', () => {
  const main = 'GoldenTestMainSecret_000000000000000000000A';
  const session = sessionSecretKeyring('golden session secret');
  for (const [key, token, text] of [
    [mainKeyring(main).content, 'v1.VdaNuvAjzonroS1oAKLmW4HJz6rNqcvoyzM3Z1fueUAXU84', 'content'],
    [mainKeyring(main).plugin('plugin-id'), 'v1.mltD2z-5kEGO-d3JYcYR8dQkADD4aukuiXapK8_H1qjaAg', 'plugin'],
    [session.content, 'v1.0E26JRrbCBtlEUualvwRs7EZ3jeRXQQ6fLdJLt-y9kyIlrI', 'content'],
    [session.plugin('plugin-id'), 'v1.hCUSHdDWs_nPMxR5wODKLf9L5zaPD1EuYhynoQk9aTcnVw', 'plugin'],
  ]) {
    assert.equal(decryptToken(key, token), text);
  }
  assert.equal(keyCheckOf(main), '_4CuuXSvIBGNRNxVu_85B5wPn9GgfTo9j6AFbny4dfo');
});

test('uses a folder of another user whose mode cannot be changed', async (t) => {
  const directory = await folder(t);
  await mkdir(directory, { mode: 0o755 });
  const fs = createRequire(import.meta.url)('node:fs');
  const chmod = t.mock.method(fs, 'chmodSync', () => {
    throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
  });
  syncBuiltinESMExports();
  try {
    assert.match(ensureMainSecret(directory), /^[A-Za-z0-9_-]{43}$/);
    assert.equal(chmod.mock.callCount(), 1);
  } finally {
    chmod.mock.restore();
    syncBuiltinESMExports();
  }
  assert.equal((await stat(join(directory, 'main-secret'))).mode & 0o777, 0o600);
});

test('on a balena device the change waits for the next start, and so do the services', opts, async (t) => {
  const { directory, secret, db, card } = await installation(t);
  const services = join(directory, '..', 'services');
  await mkdir(join(services, 'postgres'), { recursive: true });
  await writeFile(join(services, 'postgres', 'inputs'), 'hash');
  await writeFile(join(services, 'postgres', 'env'), 'values');
  const before = await card();

  await changeAtNextStart(db, { directory, services });

  assert.notEqual(readMainSecret(directory), secret);
  assert.deepEqual(readPreviousSecrets(directory), [{ kind: 'main', secret }]);
  assert.deepEqual(await readdir(join(services, 'postgres')), ['env']);
  assert.equal(await card(), before);
  await assert.rejects(changeAtNextStart(db, { directory, services }), /restart all services first/);
});

test('finds the ids of installed, renamed and npm plugins in the plugin folder', async (t) => {
  const directory = await folder(t);
  await mkdir(join(directory, 'folder-name'), { recursive: true });
  await mkdir(join(directory, 'broken'));
  await writeFile(join(directory, 'folder-name', 'plugin.json'), JSON.stringify({ name: 'manifest-name' }));
  await writeFile(join(directory, 'folder-name', 'package.json'), JSON.stringify({ name: '@example/package-name' }));
  await writeFile(join(directory, 'broken', 'plugin.json'), '{');
  await writeFile(join(directory, '.npm-plugin-state.json'), JSON.stringify([{ name: 'npm-name' }, null]));
  const emptyDatabase = { query: async () => ({ rows: [] }) };
  const idOf = (name) => createHash('sha256').update(name).digest('base64url').slice(0, 21);

  const ids = await collectPluginIds(emptyDatabase, directory);

  for (const name of ['folder-name', 'broken', 'manifest-name', '@example/package-name', 'npm-name']) {
    assert.ok(ids.includes(idOf(name)), name);
  }
  assert.ok(!(await collectPluginIds(emptyDatabase, join(directory, 'missing'))).includes(idOf('folder-name')));
});

test('parses the command', () => {
  assert.deepEqual(parseArgs(['--', 'show']), { command: 'show', dryRun: false });
  assert.deepEqual(parseArgs(['change', '--dry-run']), { command: 'change', dryRun: true });
  assert.throws(() => parseArgs([]), /Usage/);
  assert.throws(() => parseArgs(['show', '--dry-run']), /unknown argument/);
});

test('shows the stored secret and nothing when there is none', async (t) => {
  const directory = await folder(t);
  const run = () =>
    spawnSync(process.execPath, [SCRIPT, 'show'], {
      env: { ...coverageEnvironment, PATH: process.env.PATH, MAIN_SECRET_DIR: directory },
      encoding: 'utf8',
    });
  const missing = run();
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /There is no main secret/);
  assert.equal(readMainSecret(directory), null);
  const secret = ensureMainSecret(directory);
  assert.equal(run().stdout, `${secret}\n`);
});

test('does not show the secret to Nx, which would keep it in its cache', async (t) => {
  const directory = await folder(t);
  const secret = ensureMainSecret(directory);
  const { status, stdout, stderr } = spawnSync(process.execPath, [SCRIPT, 'show'], {
    encoding: 'utf8',
    env: { ...process.env, MAIN_SECRET_DIR: directory, NX_TASK_TARGET_TARGET: 'main-secret' },
  });
  assert.equal(status, 1);
  assert.match(stderr, /node apps\/api\/scripts\/main-secret\.mjs show/);
  assert.ok(!`${stdout}${stderr}`.includes(secret));
});

test('changes the secret, keeps the previous one and never prints either', opts, async (t) => {
  const { directory, secret, db, url, card } = await installation(t);
  const run = (...args) =>
    spawnSync(process.execPath, [SCRIPT, 'change', ...args], {
      env: { ...coverageEnvironment, PATH: process.env.PATH, MAIN_SECRET_DIR: directory, DATABASE_URL: url },
      encoding: 'utf8',
    });

  const checked = run('--dry-run');
  assert.equal(checked.status, 0, checked.stderr);
  assert.match(checked.stdout, /Nothing was changed/);
  assert.equal(readMainSecret(directory), secret);
  assert.equal((await db.query('SELECT "revokedAt" FROM "api_token"')).rows[0].revokedAt, null);

  const changed = run();
  assert.equal(changed.status, 0, changed.stderr);
  const next = readMainSecret(directory);
  assert.notEqual(next, secret);
  assert.ok(![secret, next].some((value) => (changed.stdout + changed.stderr).includes(value)));
  assert.equal(decryptToken(mainKeyring(next).content, await card()), 'card key');
  assert.deepEqual(readPreviousSecrets(directory), [{ kind: 'main', secret }]);
  assert.ok(await matchesKeyCheckOfDatabase(db, next));
  assert.notEqual((await db.query('SELECT "revokedAt" FROM "api_token"')).rows[0].revokedAt, null);
});

test('changes nothing when a value cannot be read, a server runs or the secret is foreign', opts, async (t) => {
  const { directory, secret, db, url, card } = await installation(t);
  const before = await card();

  const server = new pg.Client({ connectionString: url, application_name: 'attraccess' });
  await server.connect();
  await assert.rejects(() => changeMainSecret(db, { directory }), /Stop every instance/);
  await server.end();

  await db.query('INSERT INTO "nfc_card" VALUES (2, $1)', [
    encryptToken(mainKeyring(createMainSecret()).content, 'foreign'),
  ]);
  await assert.rejects(() => changeMainSecret(db, { directory }), /nfc_card\.key \(id 2\)/);
  await assert.rejects(() => changeMainSecret(db, { directory, dryRun: true }), /nfc_card\.key \(id 2\)/);
  assert.equal(readMainSecret(directory), secret);
  assert.equal(await card(), before);

  // The files were changed, the database not yet: starting Attraccess finishes that.
  rememberPreviousSecret(directory, { kind: 'main', secret });
  replaceMainSecret(directory, createMainSecret());
  await assert.rejects(() => changeMainSecret(db, { directory }), /Start Attraccess once to finish it/);

  await writeKeyCheck(db, createMainSecret());
  await assert.rejects(() => changeMainSecret(db, { directory }), /does not belong to this database/);
});
