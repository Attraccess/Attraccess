// The logins of Grafana, Nginx Proxy Manager and RabbitMQ, and the places that use the RabbitMQ login.
import { execFileSync } from 'node:child_process';
import { pbkdf2Sync } from 'node:crypto';
import {
  chmodSync,
  chownSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';
import { decryptToken, encryptToken } from '../../../apps/api/scripts/lib/main-secret.mjs';
import { sql } from './postgres.mjs';
import { DEFAULT_GRAFANA_USER, DEFAULT_PROXY_EMAIL } from './values.mjs';

function withSqlite(file, work) {
  const { uid, gid } = statSync(file);
  const database = new DatabaseSync(file);
  try {
    return work(database);
  } finally {
    database.close();
    if (process.getuid?.() === 0) chownSync(file, uid, gid);
  }
}

const hasTable = (database, name) => Boolean(database.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(name));

/** As Grafana hashes it (pkg/util/encoding.go, EncodePassword). */
const grafanaHash = (password, salt) => pbkdf2Sync(password, salt, 10_000, 50, 'sha256').toString('hex');

function writeGrafanaLogin(database, { id, login, salt }, password) {
  database.prepare('UPDATE user SET login = ?, password = ? WHERE id = ?').run(login, grafanaHash(password, salt), id);
  // Whoever signed in with the earlier password is signed out.
  if (hasTable(database, 'user_auth_token')) {
    database.prepare('DELETE FROM user_auth_token WHERE user_id = ?').run(id);
  }
}

/**
 * Sets the password of the Grafana administrator while Grafana waits: 'set', 'missing' (other users exist), 'taken'
 * (the name belongs to a user who is no server administrator) or 'empty' (no user yet: Grafana creates it with the new
 * password). Grafana ignores the case of a login. When the variable names another user than before, the default administrator becomes that user and keeps no
 * earlier password.
 */
export function setGrafanaPassword(file, user, password) {
  return withSqlite(file, (database) => {
    if (!hasTable(database, 'user') || database.prepare('SELECT count(*) AS n FROM user').get().n === 0) return 'empty';
    const find = database.prepare('SELECT id, login, salt FROM user WHERE lower(login) = lower(?) AND is_admin = 1');
    let row = find.get(user);
    if (!row) {
      // Grafana allows a login only once.
      if (database.prepare('SELECT 1 FROM user WHERE lower(login) = lower(?)').get(user)) return 'taken';
      const administrator = find.get(DEFAULT_GRAFANA_USER);
      row = administrator && { ...administrator, login: user.toLowerCase() };
    }
    if (!row) return 'missing';
    writeGrafanaLogin(database, row, password);
    return 'set';
  });
}

/**
 * Gives the new password to every other server administrator of Grafana who still has an earlier one, for example the
 * default administrator under another name. Returns their logins.
 */
export function replaceEarlierGrafanaPasswords(file, password, earlier) {
  return withSqlite(file, (database) => {
    if (!hasTable(database, 'user')) return [];
    return database
      .prepare('SELECT id, login, salt, password FROM user WHERE is_admin = 1')
      .all()
      .filter((row) => earlier.some((value) => grafanaHash(value, row.salt) === row.password))
      .map((row) => {
        writeGrafanaLogin(database, row, password);
        return row.login;
      });
  });
}

/** bcrypt through htpasswd; the password goes through stdin. `$2y$` and `$2b$` are the same algorithm. */
export function bcryptHash(password) {
  const line = execFileSync('htpasswd', ['-niBC', '13', 'x'], { input: password, encoding: 'utf8' });
  return line
    .trim()
    .slice('x:'.length)
    .replace(/^\$2y\$/, '$2b$');
}

/** True when the bcrypt hash belongs to the password. */
export function bcryptMatches(password, hash) {
  const folder = mkdtempSync(join(tmpdir(), 'setup-'));
  try {
    const file = join(folder, 'hash');
    writeFileSync(file, `x:${hash.replace(/^\$2[ab]\$/, '$2y$')}\n`, { mode: 0o600 });
    execFileSync('htpasswd', ['-vi', file, 'x'], { input: password, stdio: ['pipe', 'ignore', 'ignore'] });
    return true;
  } catch (error) {
    // 3: the password does not match.
    if (error.status === 3) return false;
    throw error;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

const PROXY_PASSWORD = "type = 'password' AND is_deleted = 0";

/**
 * Sets the password of the Nginx Proxy Manager administrator while it waits: 'set', 'missing' (other users exist) or
 * 'empty' (no user yet: {@link createProxyAdmin} creates it). The default administrator takes a new address over, as
 * in {@link setGrafanaPassword}.
 */
export function setProxyPassword(file, email, password, hash = bcryptHash) {
  return withSqlite(file, (database) => {
    if (!hasTable(database, 'user') || !hasTable(database, 'auth')) return 'empty';
    if (database.prepare('SELECT count(*) AS n FROM user WHERE is_deleted = 0').get().n === 0) return 'empty';
    const find = database.prepare('SELECT id FROM user WHERE lower(email) = lower(?) AND is_deleted = 0');
    let user = find.get(email);
    if (!user) {
      user = find.get(DEFAULT_PROXY_EMAIL);
      if (!user) return 'missing';
      database.prepare('UPDATE user SET email = ? WHERE id = ?').run(email, user.id);
    }
    database.prepare(`UPDATE auth SET secret = ? WHERE user_id = ? AND ${PROXY_PASSWORD}`).run(hash(password), user.id);
    return 'set';
  });
}

/** As {@link replaceEarlierGrafanaPasswords}, for the users of Nginx Proxy Manager. Returns their addresses. */
export function replaceEarlierProxyPasswords(
  file,
  password,
  earlier,
  { hash = bcryptHash, matches = bcryptMatches } = {},
) {
  return withSqlite(file, (database) => {
    if (!hasTable(database, 'user') || !hasTable(database, 'auth')) return [];
    return database
      .prepare(
        `SELECT user_id AS id, (SELECT email FROM user WHERE id = user_id) AS email, secret FROM auth WHERE ${PROXY_PASSWORD}`,
      )
      .all()
      .filter((row) => row.secret && earlier.some((value) => matches(value, row.secret)))
      .map((row) => {
        database
          .prepare(`UPDATE auth SET secret = ? WHERE user_id = ? AND ${PROXY_PASSWORD}`)
          .run(hash(password), row.id);
        return row.email;
      });
  });
}

const json = (body) => ({
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
  signal: AbortSignal.timeout(10_000),
});

/** The tool is up and refused; waiting longer does not help. */
class Refusal extends Error {}

/** Creates the first user of Nginx Proxy Manager; its API allows that without a login only while there is none. */
export async function createProxyAdmin(baseUrl, email, password) {
  const health = await fetch(`${baseUrl}/api/`, { signal: AbortSignal.timeout(10_000) });
  const { setup } = health.ok ? await health.json() : {};
  // An error page is no answer: taken for "there is a user", nobody would create one.
  if (typeof setup !== 'boolean') throw new Error(`its health check answered with status ${health.status}`);
  if (setup) return false;
  const response = await fetch(
    `${baseUrl}/api/users`,
    json({
      name: 'Administrator',
      nickname: 'Admin',
      email,
      roles: ['admin'],
      auth: { type: 'password', secret: password },
    }),
  );
  if (!response.ok) {
    const hint = response.status === 400 ? '; INITIAL_ADMIN_EMAIL has to be an email address' : '';
    throw new Refusal(`creating the administrator failed with status ${response.status}${hint}`);
  }
  return true;
}

/**
 * While Nginx Proxy Manager has no user, anyone who reaches its port can create the first one. So this does not give up,
 * however long the service takes to come up.
 */
export async function ensureProxyAdmin({ baseUrl, user }, password, { log, wait = 5000 }) {
  for (let attempt = 0; ; attempt++) {
    try {
      if (await createProxyAdmin(baseUrl, user, password)) log('created the administrator of Nginx Proxy Manager');
      return;
    } catch (error) {
      if (attempt % 120 === 0) {
        log(`WARNING: Nginx Proxy Manager may have no administrator yet (${error.message}); trying again`);
      }
      await sleep(wait);
    }
  }
}

/** True or false for a right or wrong login; throws while the service is not up. */
export async function checkLogin(name, { baseUrl, user, password }) {
  const basic = { authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}` };
  const signal = AbortSignal.timeout(10_000);
  const request = {
    grafana: () => fetch(`${baseUrl}/api/user`, { headers: basic, signal }),
    rabbitmq: () => fetch(`${baseUrl}/api/whoami`, { headers: basic, signal }),
    proxy: () => fetch(`${baseUrl}/api/tokens`, json({ identity: user, secret: password })),
  }[name];
  const response = await request();
  if (response.ok) return true;
  if ([400, 401, 403].includes(response.status)) return false;
  throw new Error(`status ${response.status}`);
}

/**
 * Tries a login until it works, is refused `refusals` times, or the time is over. A tool that never answered is
 * 'silent': nothing is known about its password then.
 */
export async function waitForLogin(name, target, { refusals = 24, wait = 5000, timeout = 10 * 60_000, log }) {
  const until = Date.now() + timeout;
  let refused = 0;
  let reported = false;
  for (; Date.now() < until && refused < refusals; await sleep(wait)) {
    try {
      if (name === 'proxy' && (await createProxyAdmin(target.baseUrl, target.user, target.password))) {
        log('created the administrator of Nginx Proxy Manager');
      }
      if (await checkLogin(name, target)) return 'works';
      refused++;
    } catch (error) {
      // Anything else: not up yet.
      if (error instanceof Refusal && !reported) {
        reported = true;
        log(`WARNING: Nginx Proxy Manager has no administrator yet (${error.message}); trying again`);
      }
    }
  }
  return refused > 0 ? 'refused' : 'silent';
}

/**
 * Runs beside RabbitMQ in its container: gives the administrator the password from the environment, also when it was
 * changed in the management UI. It never creates a user.
 */
export const RABBITMQ_SCRIPT = `#!/bin/sh
# Written by the setup service of the balena stack.
# As the user of the server, and only once it wrote its cookie: as root this would create a cookie the server cannot read.
rabbitmqctl() { gosu rabbitmq rabbitmqctl "$@"; }
until [ -s /var/lib/rabbitmq/.erlang.cookie ]; do sleep 1; done
login() { printf '%s\\n' "$RABBITMQ_DEFAULT_PASS" | rabbitmqctl -q "$@" "$RABBITMQ_DEFAULT_USER" >/dev/null 2>&1; }
# await_startup fails at once while the node is not there yet.
until rabbitmqctl -q await_startup --timeout 600 >/dev/null 2>&1; do sleep 2; done
login authenticate_user && exit 0
if ! rabbitmqctl -q list_users 2>/dev/null | cut -f 1 | grep -qxF "$RABBITMQ_DEFAULT_USER"; then
  echo "setup: RabbitMQ has no user $RABBITMQ_DEFAULT_USER any more. None was created; the logins of your devices stay as they are."
  exit 0
fi
if login change_password; then echo "setup: the RabbitMQ administrator has its new password"; else echo "setup: the password of the RabbitMQ administrator could not be changed"; fi
`;

/** Host names under which the services of the device reach its own RabbitMQ. */
const ownBroker = (domain) => new Set(['rabbitmq', 'proxy', 'host.docker.internal', ...(domain ? [domain] : [])]);

const literal = (value) => `'${value.replaceAll("'", "''")}'`;

/** The keyring that opens a token, or null. */
const keyringFor = (keyrings, token) =>
  keyrings.find((keyring) => {
    try {
      decryptToken(keyring.content, token);
      return true;
    } catch {
      return false;
    }
  }) ?? null;

/**
 * MQTT servers in Attraccess that use the RabbitMQ administrator get its new password, encrypted with the key the old
 * value had. Returns { updated, elsewhere, unreadable }: names of servers.
 */
export async function updateMqttServers({ databaseUrl, schema, user, password, domain, keyrings }) {
  const path = schema ? `SET search_path TO "${schema.replaceAll('"', '""')}";\n` : '';
  const result = { updated: [], elsewhere: [], unreadable: [] };
  const table = await sql(databaseUrl, `${path}SELECT to_regclass('mqtt_server') IS NOT NULL;`);
  if (table !== 't') return result;
  const rows = JSON.parse(
    await sql(
      databaseUrl,
      `${path}SELECT coalesce(json_agg(s), '[]') FROM (SELECT "id", "name", "host", "password" FROM "mqtt_server" ` +
        `WHERE "username" = ${literal(user)} AND "password" IS NOT NULL ORDER BY "id") s;`,
    ),
  );
  for (const row of rows) {
    if (!ownBroker(domain).has(row.host.trim().toLowerCase())) {
      result.elsewhere.push(row.name);
      continue;
    }
    const encrypted = row.password.startsWith('v1.');
    const keyring = encrypted ? keyringFor(keyrings, row.password) : null;
    if (encrypted && !keyring) {
      result.unreadable.push(row.name);
      continue;
    }
    if ((keyring ? decryptToken(keyring.content, row.password) : row.password) === password) continue;
    const next = keyring ? encryptToken(keyring.content, password) : password;
    // Only the value read above: Attraccess may be saving a new one.
    await sql(
      databaseUrl,
      `${path}UPDATE "mqtt_server" SET "password" = ${literal(next)} WHERE "id" = ${Number(row.id)} AND "password" = ${literal(row.password)};`,
    );
    result.updated.push(row.name);
  }
  return result;
}

const unquoted = (value) =>
  value
    .trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim();

/** Replaces the value of the key in this line of a YAML file. */
function replaceValue(lines, index, value) {
  lines[index] = lines[index].replace(/^(\s*[\w-]+:\s*).*$/, (_, key) => `${key}${JSON.stringify(value)}`);
}

/**
 * Zigbee2MQTT gets the new password when its configuration uses the administrator on this device's RabbitMQ. The
 * password may be in configuration.yaml or, as `!secret name`, in secret.yaml. Returns true when it was changed.
 */
export function updateZigbee2mqtt(folder, user, password, domain) {
  const file = join(folder, 'configuration.yaml');
  if (!existsSync(file)) return false;
  const lines = readFileSync(file, 'utf8').split('\n');
  const start = lines.findIndex((line) => /^mqtt:\s*(#.*)?$/.test(line));
  if (start < 0) return false;
  const next = lines.findIndex((line, index) => index > start && /^[^\s#]/.test(line));
  const end = next < 0 ? lines.length : next;
  const at = (key) =>
    lines.findIndex((line, index) => index > start && index < end && new RegExp(`^\\s+${key}:`).test(line));
  const valueAt = (index) => (index < 0 ? '' : lines[index].slice(lines[index].indexOf(':') + 1).trim());
  const secrets = secretsOf(folder);
  const resolved = (index) => {
    const reference = /^['"]?!secret(?:\.yaml)?\s+([\w-]+)['"]?$/.exec(valueAt(index));
    return reference ? secrets.get(reference[1]) : unquoted(valueAt(index));
  };
  const host = /^\w+:\/\/([^:/]+)/.exec(resolved(at('server')) ?? '')?.[1]?.toLowerCase();
  const passwordLine = at('password');
  if (!host || !ownBroker(domain).has(host) || resolved(at('user')) !== user || passwordLine < 0) return false;
  if (resolved(passwordLine) === password) return false;
  const reference = /^['"]?!secret(?:\.yaml)?\s+([\w-]+)['"]?$/.exec(valueAt(passwordLine));
  if (reference) return secrets.replace(reference[1], password);
  replaceValue(lines, passwordLine, password);
  replaceFile(file, lines.join('\n'));
  return true;
}

function secretsOf(folder) {
  const file = join(folder, 'secret.yaml');
  const lines = existsSync(file) ? readFileSync(file, 'utf8').split('\n') : [];
  const lineOf = (key) => lines.findIndex((line) => line.startsWith(`${key}:`));
  return {
    get: (key) => (lineOf(key) < 0 ? undefined : unquoted(lines[lineOf(key)].slice(key.length + 1))),
    replace(key, value) {
      if (lineOf(key) < 0) return false;
      replaceValue(lines, lineOf(key), value);
      replaceFile(file, lines.join('\n'));
      return true;
    },
  };
}

function replaceFile(file, content) {
  const { mode, uid, gid } = statSync(file);
  const temporary = `${file}.setup`;
  writeFileSync(temporary, content, { mode: 0o600 });
  if (process.getuid?.() === 0) chownSync(temporary, uid, gid);
  chmodSync(temporary, mode & 0o777);
  renameSync(temporary, file);
}
