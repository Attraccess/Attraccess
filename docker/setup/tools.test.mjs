import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import {
  devicePaths,
  inspectDevice,
  isWaiting,
  markManaged,
  readState,
  releaseService,
  writeState,
} from './lib/device.mjs';
import { connectionOf, scramVerifier, sql } from './lib/postgres.mjs';
import {
  checkLogin,
  createProxyAdmin,
  ensureProxyAdmin,
  replaceEarlierGrafanaPasswords,
  replaceEarlierProxyPasswords,
  setGrafanaPassword,
  setProxyPassword,
  updateZigbee2mqtt,
  waitForLogin,
} from './lib/tools.mjs';

function folder(t) {
  const path = mkdtempSync(join(tmpdir(), 'setup-'));
  t.after(() => rmSync(path, { recursive: true, force: true }));
  return path;
}

function sqlite(t, statements) {
  const file = join(folder(t), 'data.sqlite');
  const database = new DatabaseSync(file);
  database.exec(statements);
  database.close();
  return file;
}

const rows = (file, query) => {
  const database = new DatabaseSync(file);
  try {
    return database.prepare(query).all();
  } finally {
    database.close();
  }
};

test('the password verifier matches the example of RFC 7677', () => {
  assert.equal(
    scramVerifier('pencil', Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64')),
    'SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$WG5d8oPm3OtcPnkdi4Uo7BkeZkBFzpcXkuLmtbsT4qY=:wfPLwcE6nTWhTAmQ7tl2KeoiWGPlZqQxSrmfPwDl2dU=',
  );
});

test('sets the password of the Grafana administrator, and only of that user', (t) => {
  const file = sqlite(
    t,
    `CREATE TABLE user (id INTEGER, login TEXT, salt TEXT, password TEXT, is_admin INTEGER);
     INSERT INTO user VALUES (1, 'admin', 'salt', 'old', 1), (2, 'other', 'salt', 'old', 1);
     CREATE TABLE user_auth_token (id INTEGER, user_id INTEGER);
     INSERT INTO user_auth_token VALUES (1, 1), (2, 2);`,
  );
  assert.equal(setGrafanaPassword(file, 'admin', 'new'), 'set');
  assert.deepEqual(
    rows(file, 'SELECT password FROM user ORDER BY id').map((row) => row.password),
    [pbkdf2Sync('new', 'salt', 10_000, 50, 'sha256').toString('hex'), 'old'],
  );
  // Whoever signed in with the earlier password is signed out, nobody else.
  assert.deepEqual(
    rows(file, 'SELECT user_id FROM user_auth_token').map((row) => row.user_id),
    [2],
  );
  assert.equal(setGrafanaPassword(file, 'boss', 'newer'), 'set');
  assert.deepEqual(
    rows(file, 'SELECT login, password FROM user ORDER BY id').map((row) => [row.login, row.password]),
    [
      ['boss', pbkdf2Sync('newer', 'salt', 10_000, 50, 'sha256').toString('hex')],
      ['other', 'old'],
    ],
  );
  // Grafana looks for the login in lower case.
  assert.equal(setGrafanaPassword(file, 'Boss', 'newer'), 'set');
  assert.equal(rows(file, 'SELECT login FROM user ORDER BY id')[0].login, 'boss');
  assert.equal(setGrafanaPassword(file, 'gone', 'new'), 'missing');
});

const grafanaHash = (password) => pbkdf2Sync(password, 'salt', 10_000, 50, 'sha256').toString('hex');

test('leaves a Grafana user alone who is no administrator but has the chosen name', (t) => {
  const file = sqlite(
    t,
    `CREATE TABLE user (id INTEGER, login TEXT UNIQUE, salt TEXT, password TEXT, is_admin INTEGER);
     INSERT INTO user VALUES (1, 'admin', 'salt', 'old', 1), (2, 'jan', 'salt', 'own', 0);`,
  );
  assert.equal(setGrafanaPassword(file, 'Jan', 'new'), 'taken');
  assert.deepEqual(
    rows(file, 'SELECT login, password FROM user ORDER BY id').map((row) => Object.values(row)),
    [
      ['admin', 'old'],
      ['jan', 'own'],
    ],
  );
});

test('no other administrator of Grafana keeps an earlier password', (t) => {
  const file = sqlite(
    t,
    `CREATE TABLE user (id INTEGER, login TEXT, salt TEXT, password TEXT, is_admin INTEGER);
     INSERT INTO user VALUES (1, 'boss', 'salt', '${grafanaHash('attraccess')}', 1),
       (2, 'own', 'salt', '${grafanaHash('own')}', 1), (3, 'member', 'salt', '${grafanaHash('attraccess')}', 0);
     CREATE TABLE user_auth_token (id INTEGER, user_id INTEGER);
     INSERT INTO user_auth_token VALUES (1, 1), (2, 2);`,
  );
  assert.deepEqual(replaceEarlierGrafanaPasswords(file, 'new', ['attraccess', 'variable']), ['boss']);
  assert.deepEqual(
    rows(file, 'SELECT password FROM user ORDER BY id').map((row) => row.password),
    [grafanaHash('new'), grafanaHash('own'), grafanaHash('attraccess')],
  );
  assert.deepEqual(
    rows(file, 'SELECT user_id FROM user_auth_token').map((row) => row.user_id),
    [2],
  );
  assert.deepEqual(replaceEarlierGrafanaPasswords(sqlite(t, 'CREATE TABLE x (y)'), 'new', ['attraccess']), []);
});

test('no other user of the proxy keeps an earlier password', (t) => {
  const file = sqlite(
    t,
    `CREATE TABLE user (id INTEGER, email TEXT, is_deleted INTEGER);
     CREATE TABLE auth (user_id INTEGER, type TEXT, secret TEXT, is_deleted INTEGER);
     INSERT INTO user VALUES (1, 'admin@attraccess.org', 0), (2, 'boss@example.org', 0);
     INSERT INTO auth VALUES (1, 'password', 'hash of password', 0), (2, 'password', 'hash of own', 0);`,
  );
  const bcrypt = {
    hash: (password) => `hash of ${password}`,
    matches: (password, secret) => secret === `hash of ${password}`,
  };
  assert.deepEqual(replaceEarlierProxyPasswords(file, 'new', ['password'], bcrypt), ['admin@attraccess.org']);
  assert.deepEqual(
    rows(file, 'SELECT secret FROM auth ORDER BY user_id').map((row) => row.secret),
    ['hash of new', 'hash of own'],
  );
  assert.deepEqual(replaceEarlierProxyPasswords(sqlite(t, 'CREATE TABLE x (y)'), 'new', ['password'], bcrypt), []);
});

test('keeps the database password out of the command line, wherever the address has it', () => {
  for (const address of ['postgres://u:s%40cret@db/x?a=b%20c', 'postgres://u:other@db/x?password=s%40cret&a=b%20c']) {
    const { url, environment } = connectionOf(address);
    assert.equal(url, 'postgres://u@db/x?a=b%20c');
    assert.equal(environment.PGPASSWORD, 's@cret');
  }
});

test('a Grafana that has not created its administrator yet is not missing one', (t) => {
  const unfinished = [
    'CREATE TABLE migration_log (id INTEGER)',
    'CREATE TABLE user (id INTEGER, login TEXT, salt TEXT, password TEXT, is_admin INTEGER)',
  ];
  for (const statement of unfinished) {
    assert.equal(setGrafanaPassword(sqlite(t, statement), 'admin', 'new'), 'empty');
  }
});

test('sets the password of the proxy administrator, and reports a missing one', (t) => {
  const file = sqlite(
    t,
    `CREATE TABLE user (id INTEGER, email TEXT, is_deleted INTEGER);
     CREATE TABLE auth (user_id INTEGER, type TEXT, secret TEXT, is_deleted INTEGER);
     INSERT INTO user VALUES (1, 'Admin@attraccess.org', 0);
     INSERT INTO auth VALUES (1, 'password', 'old', 0);`,
  );
  const hash = (password) => `hash of ${password}`;
  assert.equal(setProxyPassword(file, 'admin@attraccess.org', 'new', hash), 'set');
  assert.equal(rows(file, 'SELECT secret FROM auth')[0].secret, 'hash of new');
  assert.equal(setProxyPassword(file, 'boss@example.org', 'newer', hash), 'set');
  assert.equal(rows(file, 'SELECT email FROM user')[0].email, 'boss@example.org');
  assert.equal(rows(file, 'SELECT secret FROM auth')[0].secret, 'hash of newer');
  assert.equal(setProxyPassword(file, 'gone@attraccess.org', 'new', hash), 'missing');
  assert.equal(setProxyPassword(sqlite(t, 'CREATE TABLE x (y)'), 'admin@attraccess.org', 'new', hash), 'empty');
});

async function server(t, handler) {
  const requests = [];
  const instance = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      requests.push({ url: request.url, body: body ? JSON.parse(body) : null });
      const { status = 200, json = {} } = handler(request);
      response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(json));
    });
  });
  await new Promise((resolve) => instance.listen(0, '127.0.0.1', resolve));
  t.after(() => instance.close());
  return { baseUrl: `http://127.0.0.1:${instance.address().port}`, requests };
}

test('creates the proxy administrator only while there is no user', async (t) => {
  let setup = false;
  const { baseUrl, requests } = await server(t, () => ({ json: { setup } }));
  assert.equal(await createProxyAdmin(baseUrl, 'a@example.org', 'secret'), true);
  assert.deepEqual(requests.at(-1).body.auth, { type: 'password', secret: 'secret' });
  setup = true;
  assert.equal(await createProxyAdmin(baseUrl, 'a@example.org', 'secret'), false);
  assert.equal(requests.at(-1).url, '/api/');
});

test('keeps trying to create the proxy administrator until the service answers', async (t) => {
  let answers = 0;
  const { baseUrl, requests } = await server(t, () => (++answers < 4 ? { status: 502 } : { json: { setup: false } }));
  const lines = [];
  await ensureProxyAdmin({ baseUrl, user: 'a@example.org' }, 'secret', { log: (line) => lines.push(line), wait: 1 });
  assert.equal(requests.filter(({ url }) => url === '/api/users').length, 1);
  assert.match(lines[0], /may have no administrator yet/);
  assert.deepEqual(lines.slice(1), ['created the administrator of Nginx Proxy Manager']);
});

test('says at once when the proxy refuses the address of the administrator', async (t) => {
  const { baseUrl } = await server(t, ({ url }) =>
    url === '/api/users' ? { status: 400 } : { json: { setup: false } },
  );
  const lines = [];
  const target = { baseUrl, user: 'admin', password: 'secret' };
  await waitForLogin('proxy', target, { wait: 5, timeout: 300, log: (line) => lines.push(line) });
  assert.equal(lines.length, 1);
  assert.match(lines[0], /status 400; INITIAL_ADMIN_EMAIL has to be an email address/);
});

test('tells a wrong login from a service that is not up', async (t) => {
  let status = 200;
  const { baseUrl } = await server(t, () => ({ status }));
  const login = { baseUrl, user: 'admin', password: 'x' };
  assert.equal(await checkLogin('grafana', login), true);
  status = 401;
  assert.equal(await checkLogin('proxy', login), false);
  status = 502;
  await assert.rejects(checkLogin('rabbitmq', login), /status 502/);
});

test('a tool that never answers is not taken for a changed password', async (t) => {
  let status = 502;
  const server = createServer((_, response) => response.writeHead(status).end('{}'));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const login = { baseUrl: `http://127.0.0.1:${server.address().port}`, user: 'admin', password: 'secret' };
  const options = { refusals: 2, wait: 5, log: () => undefined };
  assert.equal(await waitForLogin('grafana', login, { ...options, timeout: 200 }), 'silent');
  status = 401;
  assert.equal(await waitForLogin('grafana', login, options), 'refused');
  status = 200;
  assert.equal(await waitForLogin('grafana', login, options), 'works');
});

test('a psql that ends before it read the statement fails like any other', async (t) => {
  const bin = folder(t);
  writeFileSync(join(bin, 'psql'), '#!/bin/sh\nexit 2\n', { mode: 0o755 });
  const { PATH } = process.env;
  process.env.PATH = `${bin}:${PATH}`;
  t.after(() => (process.env.PATH = PATH));
  // More than a pipe holds, so writing it always meets the closed end.
  const statement = `SELECT '${'x'.repeat(1024 * 1024)}'`;
  await assert.rejects(sql('postgres://user:password@db/name', statement), { code: 2 });
});

const MQTT = (server, user, password) =>
  `homeassistant: false\nmqtt:\n  # broker\n  server: ${server}\n  user: ${user}\n  password: ${password}\nserial:\n  password: untouched\n`;

test('Zigbee2MQTT gets the new password when it uses the administrator on this device', (t) => {
  const path = folder(t);
  const file = join(path, 'configuration.yaml');
  writeFileSync(file, MQTT('mqtt://rabbitmq:1883', 'attraccess', "'old'"));
  assert.equal(updateZigbee2mqtt(path, 'attraccess', 'new'), true);
  assert.equal(readFileSync(file, 'utf8'), MQTT('mqtt://rabbitmq:1883', 'attraccess', '"new"'));
  assert.equal(updateZigbee2mqtt(path, 'attraccess', 'new'), false);
});

test('Zigbee2MQTT keeps logins of its own and of other brokers', (t) => {
  const path = folder(t);
  const file = join(path, 'configuration.yaml');
  assert.equal(updateZigbee2mqtt(path, 'attraccess', 'new'), false);
  for (const content of [
    MQTT('mqtt://rabbitmq:1883', 'zigbee', 'old'),
    MQTT('mqtt://broker.example.org', 'attraccess', 'old'),
    'serial:\n  port: x\n',
  ]) {
    writeFileSync(file, content);
    assert.equal(updateZigbee2mqtt(path, 'attraccess', 'new'), false);
    assert.equal(readFileSync(file, 'utf8'), content);
  }
});

test('Zigbee2MQTT: a password in secret.yaml is changed there', (t) => {
  const path = folder(t);
  writeFileSync(join(path, 'configuration.yaml'), MQTT('mqtt://proxy:1883', 'attraccess', "'!secret.yaml broker'"));
  writeFileSync(join(path, 'secret.yaml'), 'other: x\nbroker: old\n');
  assert.equal(updateZigbee2mqtt(path, 'attraccess', 'new'), true);
  assert.equal(readFileSync(join(path, 'secret.yaml'), 'utf8'), 'other: x\nbroker: "new"\n');
});

test('a device counts as existing by the files of its servers', (t) => {
  const root = folder(t);
  const paths = devicePaths({ SETUP_VOLUMES_DIR: root, SERVICE_SECRETS_DIR: join(root, 'services') });
  assert.deepEqual(inspectDevice(paths), {
    postgres: false,
    sqlite: false,
    grafana: false,
    proxy: false,
    managed: false,
  });
  assert.equal(readState(paths), null);
  writeState(paths, { leftover: {} });
  assert.deepEqual(readState(paths), { leftover: {} });
  // PostgreSQL 18 keeps its data in a folder per version.
  mkdirSync(join(root, 'postgres', '18', 'docker'), { recursive: true });
  writeFileSync(join(root, 'postgres', '18', 'docker', 'PG_VERSION'), '18\n');
  assert.equal(inspectDevice(paths).postgres, true);
  rmSync(join(root, 'postgres'), { recursive: true });
  // A folder that does not exist (a volume that is not mounted) is not created.
  markManaged(paths, 'a'.repeat(43));
  assert.equal(inspectDevice(paths).managed, false);
});

test('a service waits until its values and the hash of its variables are there', (t) => {
  const root = folder(t);
  const paths = devicePaths({ SETUP_VOLUMES_DIR: root, SERVICE_SECRETS_DIR: join(root, 'services') });
  assert.equal(isWaiting(paths, 'grafana', 'A', 'hash'), true);
  releaseService(paths, 'grafana', 'A', 'hash');
  assert.equal(isWaiting(paths, 'grafana', 'A', 'hash'), false);
  assert.equal(isWaiting(paths, 'grafana', 'B', 'hash'), true);
});
