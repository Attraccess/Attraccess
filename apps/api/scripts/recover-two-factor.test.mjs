import assert from 'node:assert/strict';
import { createHmac, hkdfSync } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { writeKeyCheck } from './lib/convert-secrets.mjs';
import { postgresProvider } from './lib/database-provider.mjs';
import { createMainSecret, ensureMainSecret } from './lib/main-secret.mjs';
import {
  coverageEnvironment,
  createTestDatabase,
  skipWithoutPostgres,
  TEST_DATABASE_URL,
} from './lib/test-postgres.mjs';
import {
  generateCode,
  hashRecoveryCode,
  normalizeCode,
  parseArgs,
  RecoveryRefusedError,
  recoverTwoFactor,
  recoveryHashKey,
  revokeValkeySessions,
  resolveDatabaseUrl,
  validateReason,
} from './recover-two-factor.mjs';

const opts = { skip: skipWithoutPostgres };
const SECRET = createMainSecret();
const REASON = 'Lost phone, identity checked at the desk';
const SCRIPT = fileURLToPath(new URL('./recover-two-factor.mjs', import.meta.url));

/** The API's algorithm (TokenHashService.hashRecoveryCode), written out again here independently. */
function apiHash(secret, normalizedCode, context = 'recovery') {
  const key = Buffer.from(
    hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from('attraccess/main-secret', 'utf8'),
      Buffer.from(`attraccess/v1/token-hash/${context}`, 'utf8'),
      32,
    ),
  );
  return createHmac('sha256', key).update(normalizedCode, 'utf8').digest('base64url');
}

/** The tables the script touches, as the migrations create them (only the columns it reads or writes plus keys). */
async function database(t) {
  const created = await createTestDatabase('attraccess_recover_2fa_test');
  t.after(() => created.drop());
  const q = (sql) => created.db.query(sql);
  await q(
    `CREATE TABLE "user" ("id" SERIAL PRIMARY KEY, "username" text NOT NULL, "passwordResetToken" text, "passwordResetTokenExpiresAt" timestamptz, "deletedAt" timestamptz)`,
  );
  await q(
    `CREATE TABLE "authentication_detail" ("id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "type" text NOT NULL, "totpSecret" text, "totpEnabledAt" timestamptz)`,
  );
  await q(`CREATE TABLE "session" ("id" SERIAL PRIMARY KEY, "token" text NOT NULL, "userId" integer NOT NULL)`);
  await q(
    `CREATE TABLE "two_factor_admin_code" ("id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "codeHash" character varying(64) NOT NULL, "issuerId" integer, "issuedAt" timestamptz NOT NULL, "expiresAt" timestamptz NOT NULL, "consumedAt" timestamptz)`,
  );
  await q(`CREATE UNIQUE INDEX ON "two_factor_admin_code" ("userId", "codeHash")`);
  await q(
    `CREATE TABLE "two_factor_user_state" ("userId" integer PRIMARY KEY, "passwordResetByEmailAt" timestamptz, "passwordSetByAdminAt" timestamptz, "adminCodeIssuedAt" timestamptz, "recoveryPending" boolean NOT NULL DEFAULT false)`,
  );
  await q(
    `CREATE TABLE "two_factor_recovery_request" ("id" SERIAL PRIMARY KEY, "userId" integer NOT NULL, "status" character varying(16) NOT NULL)`,
  );
  await q(
    `CREATE TABLE "audit_log" ("id" SERIAL PRIMARY KEY, "at" timestamptz NOT NULL, "domain" character varying NOT NULL, "pluginId" character varying, "action" character varying NOT NULL, "operationId" character varying NOT NULL, "actorId" integer, "authenticationMethod" character varying, "apiTokenId" integer, "outcome" character varying NOT NULL, "subjectType" character varying NOT NULL, "subjectId" bigint, "ipAddress" character varying, "userAgent" character varying, "details" json NOT NULL, CONSTRAINT "CHK_audit_log_details_size" CHECK (octet_length("details"::text) <= 4096))`,
  );
  return created;
}

const all = (db, sql, params = []) => postgresProvider.all(db, sql, params);

/** A password user with two-factor on (id 1, "Alice"), unless overridden. */
async function addUser(db, { username = 'Alice', totp = true, sso = false, deleted = false } = {}) {
  const [{ id }] = await all(db, `INSERT INTO "user" ("username", "deletedAt") VALUES (?, ?) RETURNING "id"`, [
    username,
    deleted ? new Date() : null,
  ]);
  await all(db, `INSERT INTO "authentication_detail" ("userId", "type") VALUES (?, 'local_password')`, [id]);
  if (totp) {
    await all(
      db,
      `INSERT INTO "authentication_detail" ("userId", "type", "totpSecret", "totpEnabledAt") VALUES (?, 'totp', 'enc', now())`,
      [id],
    );
  }
  if (sso) await all(db, `INSERT INTO "authentication_detail" ("userId", "type") VALUES (?, 'sso')`, [id]);
  return id;
}

const recover = (db, user = 'alice', reason = REASON) => recoverTwoFactor(db, { user, reason, secret: SECRET });

test('stores the hash the API computes, and the printed code normalizes to it', opts, async (t) => {
  const { db } = await database(t);
  const id = await addUser(db);
  const before = Date.now();
  const result = await recover(db);
  assert.match(result.code, /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{5}$/);
  const rows = await all(db, `SELECT * FROM "two_factor_admin_code"`);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].userId, id);
  assert.equal(rows[0].issuerId, null);
  assert.equal(rows[0].consumedAt, null);
  assert.equal(rows[0].codeHash, apiHash(SECRET, result.code.replace('-', '')));
  assert.equal(rows[0].codeHash, apiHash(SECRET, normalizeCode(result.code.toLowerCase().replace('-', ' '))));
  assert.ok(!JSON.stringify(rows).includes(result.code));
  const minutes = (rows[0].expiresAt.getTime() - rows[0].issuedAt.getTime()) / 60_000;
  assert.equal(minutes, 30);
  assert.ok(rows[0].issuedAt.getTime() >= before - 1000);
  assert.equal(result.expiresAt.getTime(), rows[0].expiresAt.getTime());
});

test('the recovery hash context differs from the session hash context', () => {
  const normalized = 'ABCDEFGHJK';
  assert.equal(hashRecoveryCode(SECRET, 'ABCDE-FGHJK'), apiHash(SECRET, normalized, 'recovery'));
  assert.notEqual(hashRecoveryCode(SECRET, normalized), apiHash(SECRET, normalized, 'session'));
  assert.notEqual(hashRecoveryCode(SECRET, normalized), hashRecoveryCode(`${SECRET}x`, normalized));
  assert.equal(recoveryHashKey(SECRET).length, 32);
  assert.throws(() => hashRecoveryCode(SECRET, 'short'), TypeError);
});

test('hashes the golden code to the value the API pins (token-hash.recovery-code.golden.spec.ts)', () => {
  // Same literals as the API spec: a change of either side's algorithm fails one of the two.
  const GOLDEN_SECRET = 'golden-auth-session-secret-ATT-1471';
  const GOLDEN_HASH = 'ERN2jhD0YDzzCt8YQxWlVjwRyZVFelQUrIqBn-cQMSk';
  assert.equal(hashRecoveryCode(GOLDEN_SECRET, 'ABCDEFGHJK'), GOLDEN_HASH);
  assert.equal(hashRecoveryCode(GOLDEN_SECRET, 'abcde-fghjk'), GOLDEN_HASH);
  assert.equal(hashRecoveryCode(GOLDEN_SECRET, ' ab cde-FGH jk '), GOLDEN_HASH);
});

test('generates codes from the readable alphabet', () => {
  for (let i = 0; i < 50; i++) assert.match(generateCode(), /^[A-HJKMN-Z2-9]{5}-[A-HJKMN-Z2-9]{5}$/);
  assert.notEqual(generateCode(), generateCode());
});

test(
  'replaces an earlier unused code, sets adminCodeIssuedAt, clears the reset token, ends sessions',
  opts,
  async (t) => {
    const { db } = await database(t);
    const id = await addUser(db);
    const other = await addUser(db, { username: 'bob' });
    await all(
      db,
      `UPDATE "user" SET "passwordResetToken" = 'tok', "passwordResetTokenExpiresAt" = now() + interval '1 hour' WHERE "id" = ?`,
      [id],
    );
    await all(db, `INSERT INTO "session" ("token", "userId") VALUES ('a', ?), ('b', ?), ('c', ?)`, [id, id, other]);
    await all(
      db,
      `INSERT INTO "two_factor_admin_code" ("userId", "codeHash", "issuedAt", "expiresAt") VALUES (?, 'old', now(), now())`,
      [id],
    );
    await all(
      db,
      `INSERT INTO "two_factor_admin_code" ("userId", "codeHash", "issuedAt", "expiresAt") VALUES (?, 'bobs', now(), now())`,
      [other],
    );
    await all(db, `INSERT INTO "two_factor_user_state" ("userId", "recoveryPending") VALUES (?, true)`, [id]);
    await all(
      db,
      `INSERT INTO "two_factor_recovery_request" ("userId", "status") VALUES (?, 'pending'), (?, 'approved'), (?, 'rejected'), (?, 'pending')`,
      [id, id, id, other],
    );

    const first = await recover(db);
    const second = await recover(db, String(id));
    assert.notEqual(first.code, second.code);

    const codes = await all(db, `SELECT "userId", "codeHash" FROM "two_factor_admin_code" ORDER BY "userId"`);
    assert.deepEqual(
      codes.map((c) => c.codeHash),
      [apiHash(SECRET, second.code.replace('-', '')), 'bobs'],
    );
    const [state] = await all(db, `SELECT * FROM "two_factor_user_state" WHERE "userId" = ?`, [id]);
    assert.ok(state.adminCodeIssuedAt instanceof Date);
    assert.equal(state.recoveryPending, true);
    const [user] = await all(db, `SELECT * FROM "user" WHERE "id" = ?`, [id]);
    assert.equal(user.passwordResetToken, null);
    assert.equal(user.passwordResetTokenExpiresAt, null);
    assert.deepEqual(
      (await all(db, `SELECT "token" FROM "session"`)).map((s) => s.token),
      ['c'],
    );
    const requests = await all(db, `SELECT "userId", "status" FROM "two_factor_recovery_request" ORDER BY "id"`);
    assert.deepEqual(
      requests.map((r) => r.status),
      ['cancelled', 'cancelled', 'rejected', 'pending'],
    );
  },
);

test('writes the audit row of an administrator reset without an actor', opts, async (t) => {
  const { db } = await database(t);
  const id = await addUser(db);
  await recover(db);
  const [row] = await all(db, `SELECT * FROM "audit_log"`);
  assert.equal(row.domain, 'identity');
  assert.equal(row.action, 'identity.two_factor_admin_reset');
  assert.equal(row.outcome, 'succeeded');
  assert.equal(row.actorId, null);
  assert.equal(row.authenticationMethod, null);
  assert.equal(row.apiTokenId, null);
  assert.equal(row.pluginId, null);
  assert.equal(row.subjectType, 'identity.user');
  assert.equal(Number(row.subjectId), id);
  assert.match(row.operationId, /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(row.details, { method: 'server_cli', recoveryReason: REASON });
});

test('fits a long multi-byte reason into the audit details limit', opts, async (t) => {
  const { db } = await database(t);
  await addUser(db);
  await recover(db, 'alice', '€'.repeat(500));
  const [row] = await all(db, `SELECT * FROM "audit_log"`);
  assert.ok(Buffer.byteLength(JSON.stringify(row.details), 'utf8') <= 4096);
  assert.ok(row.details.recoveryReason.endsWith('...'));
  assert.ok(Buffer.byteLength(JSON.stringify(row.details.recoveryReason), 'utf8') <= 600);
});

test('works for the only administrator, by id or case-insensitive username', opts, async (t) => {
  const { db } = await database(t);
  await addUser(db, { username: 'Admin' });
  assert.ok((await recover(db, 'ADMIN')).code);
  assert.ok((await recover(db, '1')).code);
});

test('prefers the exact username, and refuses a case-insensitive name several users share', opts, async (t) => {
  const { db } = await database(t);
  const upper = await addUser(db, { username: 'Alice' });
  const lower = await addUser(db, { username: 'alice' });
  await addUser(db, { username: 'Carol' });
  await addUser(db, { username: 'CAROL', deleted: true });

  assert.equal((await recover(db, 'Alice')).userId, upper);
  assert.equal((await recover(db, 'alice')).userId, lower);
  // A deleted user does not make the name ambiguous.
  assert.equal((await recover(db, 'carol')).username, 'Carol');

  await all(db, `DELETE FROM "two_factor_admin_code"`);
  await all(db, `DELETE FROM "audit_log"`);
  await assert.rejects(
    () => recover(db, 'ALICE'),
    (error) => {
      assert.ok(error instanceof RecoveryRefusedError);
      assert.match(error.message, /matches several users/);
      assert.match(error.message, new RegExp(`"Alice" \\(id ${upper}\\), "alice" \\(id ${lower}\\)`));
      assert.match(error.message, /numeric id/);
      return true;
    },
  );
  assert.equal((await all(db, `SELECT 1 FROM "two_factor_admin_code"`)).length, 0);
  assert.equal((await all(db, `SELECT 1 FROM "audit_log"`)).length, 0);
});

test('refuses digits that are the id of one user and the username of another', opts, async (t) => {
  const { db } = await database(t);
  const admin = await addUser(db, { username: 'Admin' });
  const numeric = await addUser(db, { username: String(admin) });
  const self = await addUser(db, { username: '3' });
  assert.equal(self, 3);

  await assert.rejects(
    () => recover(db, String(admin)),
    (error) => {
      assert.ok(error instanceof RecoveryRefusedError);
      assert.match(
        error.message,
        new RegExp(`id of "Admin" \\(id ${admin}\\) and the username of "${admin}" \\(id ${numeric}\\)`),
      );
      assert.match(error.message, new RegExp(`Use the username "Admin" or the id ${numeric}`));
      return true;
    },
  );
  assert.equal((await all(db, `SELECT 1 FROM "two_factor_admin_code"`)).length, 0);
  // Both ways out of the refusal work.
  assert.equal((await recover(db, 'Admin')).userId, admin);
  assert.equal((await recover(db, String(numeric))).userId, numeric);
  // Id and username naming the same user are not ambiguous.
  assert.equal((await recover(db, '3')).userId, self);
  // Digits beyond the id range are only a username, not a database error.
  await assert.rejects(() => recover(db, '99999999999'), /No active user/);
});

test(
  'refuses an SSO user, a user without two-factor, an unknown or deleted user, and changes nothing',
  opts,
  async (t) => {
    const { db } = await database(t);
    await addUser(db, { username: 'sso', sso: true });
    await addUser(db, { username: 'plain', totp: false });
    await addUser(db, { username: 'gone', deleted: true });
    await all(db, `INSERT INTO "authentication_detail" ("userId", "type", "totpSecret") VALUES (2, 'totp', 'half')`);
    await all(db, `INSERT INTO "session" ("token", "userId") VALUES ('a', 1), ('b', 2)`);
    await assert.rejects(() => recover(db, 'sso'), /single sign-on/);
    await assert.rejects(() => recover(db, 'plain'), /no two-factor/);
    await assert.rejects(() => recover(db, 'gone'), /No active user/);
    await assert.rejects(() => recover(db, 'nobody'), /No active user/);
    await assert.rejects(() => recover(db, '999'), /No active user/);
    for (const table of ['two_factor_admin_code', 'two_factor_user_state', 'audit_log']) {
      assert.equal((await all(db, `SELECT 1 FROM "${table}"`)).length, 0, table);
    }
    assert.equal((await all(db, `SELECT 1 FROM "session"`)).length, 2);
  },
);

test('rolls everything back when a step fails', opts, async (t) => {
  const { db } = await database(t);
  await addUser(db);
  await all(db, `INSERT INTO "session" ("token", "userId") VALUES ('a', 1)`);
  await all(db, `DROP TABLE "audit_log"`);
  await assert.rejects(() => recover(db));
  assert.equal((await all(db, `SELECT 1 FROM "two_factor_admin_code"`)).length, 0);
  assert.equal((await all(db, `SELECT 1 FROM "session"`)).length, 1);
});

test('requires a reason of 10 to 500 characters and the secret', opts, async (t) => {
  const { db } = await database(t);
  await addUser(db);
  await assert.rejects(() => recover(db, 'alice', null), /--reason is required/);
  await assert.rejects(() => recover(db, 'alice', 'too short'), /10 to 500/);
  await assert.rejects(() => recover(db, 'alice', 'x'.repeat(501)), /10 to 500/);
  await assert.rejects(() => recover(db, 'alice', 'line one\nline two here'), /control characters/);
  await assert.rejects(() => recoverTwoFactor(db, { user: 'alice', reason: REASON, secret: '' }), /main secret/);
  assert.equal((await all(db, `SELECT 1 FROM "two_factor_admin_code"`)).length, 0);
});

test('validates the reason and parses the arguments', () => {
  assert.equal(validateReason(`  ${REASON}  `), REASON);
  const env = { DATABASE_URL: ' postgres://u:p@db:5432/attraccess ' };
  assert.equal(resolveDatabaseUrl(env), 'postgres://u:p@db:5432/attraccess');
  assert.deepEqual(parseArgs(['--user', 'alice', '--reason', REASON], env), {
    user: 'alice',
    reason: REASON,
    databaseUrl: 'postgres://u:p@db:5432/attraccess',
  });
  assert.deepEqual(parseArgs(['--', `--user=7`, `--reason=${REASON}`, '--db=postgres://x/y'], {}), {
    user: '7',
    reason: REASON,
    databaseUrl: 'postgres://x/y',
  });
  assert.throws(() => parseArgs(['--reason', REASON], env), /--user .* is required/);
  assert.throws(() => parseArgs(['--user', 'alice'], env), /--reason is required/);
  assert.throws(() => parseArgs(['--user', 'alice', '--reason', 'short'], env), /10 to 500/);
  assert.throws(() => parseArgs(['--user'], env), /--user needs a value/);
  assert.throws(() => parseArgs(['--user', 'a', '--code', 'x'], env), /unknown argument/);
});

test('ends Valkey sessions through the revoke script, and only warns when it cannot', async () => {
  assert.deepEqual(await revokeValkeySessions(7, {}), { skipped: true });

  const calls = [];
  class FakeRedis {
    constructor(url) {
      calls.push(['new', url]);
    }
    on() {
      return this;
    }
    async connect() {
      return undefined;
    }
    async eval(script, keys, key, now) {
      calls.push(['eval', keys, key, typeof now, script.includes("'session:' .. token")]);
      return 2;
    }
    disconnect() {
      calls.push(['disconnect']);
    }
  }
  const ok = await revokeValkeySessions(7, { VALKEY_URL: 'redis://valkey:6379' }, async () => ({ default: FakeRedis }));
  assert.deepEqual(ok, { revoked: 2 });
  assert.deepEqual(calls, [
    ['new', 'redis://valkey:6379'],
    ['eval', 1, 'user_sessions:7', 'number', true],
    ['disconnect'],
  ]);

  const missing = await revokeValkeySessions(7, { VALKEY_URL: 'redis://:secret@valkey' }, async () => {
    throw Object.assign(new Error('Cannot find package redis://:secret@valkey'), { code: 'ERR_MODULE_NOT_FOUND' });
  });
  assert.deepEqual(missing, { warning: 'ERR_MODULE_NOT_FOUND' });
  assert.ok(!JSON.stringify(missing).includes('secret'));
});

test('prints the code exactly once, without the secret, and exits 1 on a refusal', opts, async (t) => {
  const created = await database(t);
  await addUser(created.db);
  const directory = await mkdtemp(join(tmpdir(), 'recover-2fa-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  ensureMainSecret(directory, SECRET);
  await created.db.query(
    'CREATE TABLE "setting" ("parent" text, "key" text, "value" text, "updatedAt" timestamptz, UNIQUE ("parent", "key"))',
  );
  await writeKeyCheck(created.db, SECRET);
  const env = {
    ...coverageEnvironment,
    PATH: process.env.PATH,
    DATABASE_URL: created.url,
    MAIN_SECRET_DIR: directory,
  };
  const run = (args, extra = {}) =>
    spawnSync(process.execPath, [SCRIPT, ...args], { env: { ...env, ...extra }, encoding: 'utf8' });

  const done = run(['--user', 'alice', '--reason', REASON]);
  assert.equal(done.status, 0, done.stderr);
  const code = /Recovery code: ([A-Z2-9]{5}-[A-Z2-9]{5})/.exec(done.stdout)?.[1];
  assert.ok(code, done.stdout);
  assert.equal(done.stdout.split(code).length - 1, 1);
  assert.ok(!done.stderr.includes(code));
  assert.ok(!(done.stdout + done.stderr).includes(SECRET));
  assert.match(done.stdout, /Hand this code over in person\. It is not sent anywhere\./);
  assert.match(done.stdout, /30 minutes/);
  assert.match(done.stdout, /7 days/);
  const [row] = await all(created.db, `SELECT "codeHash" FROM "two_factor_admin_code"`);
  assert.equal(row.codeHash, apiHash(SECRET, code.replace('-', '')));

  const refused = run(['--user', 'nobody', '--reason', REASON]);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /No active user "nobody"/);
  assert.equal(refused.stdout, '');
  const elsewhere = run(['--user', 'alice', '--reason', REASON], { MAIN_SECRET_DIR: join(directory, 'none') });
  assert.match(elsewhere.stderr, /There is no main secret in/);
  await writeKeyCheck(created.db, createMainSecret());
  const foreign = run(['--user', 'alice', '--reason', REASON]);
  assert.match(foreign.stderr, /does not belong to this database/);
  assert.equal(run(['--user', 'alice', '--reason', 'short']).status, 1);
  assert.ok(TEST_DATABASE_URL);
});

test('runs as a plain Node script without TypeScript sources', async () => {
  const source = await readFile(SCRIPT, 'utf8');
  assert.doesNotMatch(source, /from\s+['"][^'"]+\.ts['"]/);
  assert.doesNotMatch(source, /import\(\s*['"][^'"]+\.ts['"]\s*\)/);
});
