import assert from 'node:assert/strict';
import { pbkdf2Sync } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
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
import { scramVerifier } from './lib/postgres.mjs';
import { checkLogin, createProxyAdmin, setGrafanaPassword, setProxyPassword, updateZigbee2mqtt } from './lib/tools.mjs';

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
     INSERT INTO user VALUES (1, 'admin', 'salt', 'old', 1), (2, 'other', 'salt', 'old', 1);`,
  );
  assert.equal(setGrafanaPassword(file, 'admin', 'new'), true);
  assert.deepEqual(
    rows(file, 'SELECT password FROM user ORDER BY id').map((row) => row.password),
    [pbkdf2Sync('new', 'salt', 10_000, 50, 'sha256').toString('hex'), 'old'],
  );
  assert.equal(setGrafanaPassword(file, 'boss', 'newer'), true);
  assert.deepEqual(
    rows(file, 'SELECT login, password FROM user ORDER BY id').map((row) => [row.login, row.password]),
    [
      ['boss', pbkdf2Sync('newer', 'salt', 10_000, 50, 'sha256').toString('hex')],
      ['other', 'old'],
    ],
  );
  assert.equal(setGrafanaPassword(file, 'gone', 'new'), false);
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
