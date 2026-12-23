// Runs the setup as on a device: its own process on temporary volumes, with stand-ins for the database and the tools.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  createMainSecret,
  decryptToken,
  encryptToken,
  mainKeyring,
  sessionSecretKeyring,
} from '../../apps/api/scripts/lib/main-secret.mjs';
import { scramVerifier } from './lib/postgres.mjs';
import { derivePassword, EARLIER_SESSION_SECRET } from './lib/values.mjs';

const SETUP = fileURLToPath(new URL('./setup.mjs', import.meta.url));
const FAKE_COMMAND = fileURLToPath(new URL('./test/fake-command.mjs', import.meta.url));
const NEW_DEVICE = {
  ATTRACCESS_BASE_DOMAIN: 'space.example.org',
  BACKUP_REPOSITORY: '/repository',
  BACKUP_PASSWORD: 'backup-password',
};
const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/** Grafana, RabbitMQ and Nginx Proxy Manager on one address: they accept the password their service has now. */
async function startTools(t, device) {
  const created = [];
  const passwordOf = (service, name) =>
    new RegExp(`${name}='([^']*)'`).exec(readFileSync(device.service(service, 'env'), 'utf8'))?.[1];
  const basic = (request) => Buffer.from(request.headers.authorization.slice('Basic '.length), 'base64').toString();
  /** The status a tool answers with. */
  const answer = (request, body) => {
    const statusOf = (accepted) => (accepted ? 200 : 401);
    switch (request.url) {
      case '/api/':
        return 200;
      case '/api/users':
        created.push(body.auth.secret);
        return 200;
      case '/api/tokens':
        return statusOf(created.includes(body.secret) || device.proxySecret() === `$2b$${sha256(body.secret)}`);
      case '/api/user':
        return statusOf(basic(request) === `admin:${passwordOf('grafana', 'GF_SECURITY_ADMIN_PASSWORD')}`);
      case '/api/whoami':
        return statusOf(basic(request) === `attraccess:${passwordOf('rabbitmq', 'RABBITMQ_DEFAULT_PASS')}`);
      default:
        return 404;
    }
  };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk) => (body += chunk));
    request.on('end', () => {
      const status = answer(request, body && JSON.parse(body));
      const setup = created.length > 0 || device.proxySecret() !== undefined;
      response.writeHead(status).end(JSON.stringify({ setup }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

async function createDevice(t, database = {}) {
  const root = mkdtempSync(join(tmpdir(), 'setup-device-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const at = (...path) => join(root, ...path);
  for (const folder of ['postgres', 'attraccess', 'grafana', 'proxy']) {
    mkdirSync(at('volumes', folder), { recursive: true });
  }
  mkdirSync(at('bin'));
  for (const command of ['psql', 'pg_dump', 'htpasswd']) {
    writeFileSync(at('bin', command), `#!/bin/sh\nexec "${process.execPath}" "${FAKE_COMMAND}" ${command} "$@"\n`);
    chmodSync(at('bin', command), 0o755);
  }
  writeFileSync(at('database.json'), JSON.stringify(database));
  const proxyFile = at('volumes', 'proxy', 'database.sqlite');
  const device = {
    at,
    service: (name, file) => at('services', name, file),
    proxySecret() {
      if (!existsSync(proxyFile)) return undefined;
      const sqlite = new DatabaseSync(proxyFile);
      try {
        return sqlite.prepare('SELECT secret FROM auth').get().secret;
      } finally {
        sqlite.close();
      }
    },
    mainSecret: () => readFileSync(at('main-secret', 'main-secret'), 'utf8').trim(),
    database: () => JSON.parse(readFileSync(at('database.json'), 'utf8')),
    accepts(password) {
      const { verifier } = device.database();
      const [, salt] = /:([^$]+)\$/.exec(verifier);
      return scramVerifier(password, Buffer.from(salt, 'base64')) === verifier;
    },
  };
  const tools = await startTools(t, device);
  /** One start of the setup with these device variables, ended early once it prints `stopAfter`. */
  device.start = (variables, stopAfter) =>
    new Promise((resolve) => {
      const inherited = ['NODE_OPTIONS', 'CRAP_NODE_MANIFEST'].filter((name) => process.env[name]);
      const child = spawn(process.execPath, [SETUP], {
        env: {
          ...Object.fromEntries(inherited.map((name) => [name, process.env[name]])),
          PATH: `${at('bin')}${delimiter}${process.env.PATH}`,
          FAKE_DATABASE: at('database.json'),
          SETUP_VOLUMES_DIR: at('volumes'),
          MAIN_SECRET_DIR: at('main-secret'),
          SERVICE_SECRETS_DIR: at('services'),
          SETUP_PROXY_URL: tools,
          SETUP_GRAFANA_URL: tools,
          SETUP_RABBITMQ_URL: tools,
          ...variables,
        },
      });
      let output = '';
      for (const stream of [child.stdout, child.stderr]) {
        stream.on('data', (chunk) => {
          output += chunk;
          if (stopAfter && output.includes(stopAfter)) child.kill();
        });
      }
      child.on('close', (code) => resolve({ code, output }));
    });
  return device;
}

/** What an earlier release left behind: data of PostgreSQL, Grafana and Nginx Proxy Manager. */
function addEarlierData(device) {
  mkdirSync(device.at('volumes', 'postgres', 'data'), { recursive: true });
  writeFileSync(device.at('volumes', 'postgres', 'data', 'PG_VERSION'), '18\n');
  const sqlite = (path, statements) => {
    const database = new DatabaseSync(device.at('volumes', ...path));
    database.exec(statements);
    database.close();
  };
  sqlite(
    ['grafana', 'grafana.db'],
    `CREATE TABLE user (id INTEGER, login TEXT, salt TEXT, password TEXT, is_admin INTEGER);
     INSERT INTO user VALUES (1, 'admin', 'salt', 'old', 1);`,
  );
  sqlite(
    ['proxy', 'database.sqlite'],
    `CREATE TABLE user (id INTEGER, email TEXT, is_deleted INTEGER);
     CREATE TABLE auth (user_id INTEGER, type TEXT, secret TEXT, is_deleted INTEGER);
     INSERT INTO user VALUES (1, 'admin@attraccess.org', 0);
     INSERT INTO auth VALUES (1, 'password', 'old', 0);`,
  );
}

test('a new device without its variables stops and creates nothing', async (t) => {
  const device = await createDevice(t);
  const { code, output } = await device.start({});
  assert.equal(code, 1);
  assert.match(output, /missing ATTRACCESS_BASE_DOMAIN, BACKUP_REPOSITORY, BACKUP_PASSWORD\. Set them/);
  assert.match((await device.start({ BACKUP_DISABLED: 'true' })).output, /missing ATTRACCESS_BASE_DOMAIN\. Set it/);
  assert.equal(existsSync(device.at('main-secret')), false);
  assert.equal(existsSync(device.at('services')), false);
});

test('a new device gets passwords from its main secret, keeps them, and prints none', async (t) => {
  const device = await createDevice(t);
  const first = await device.start(NEW_DEVICE);
  assert.equal(first.code, 0, first.output);
  const secret = device.mainSecret();
  assert.ok(device.accepts(derivePassword(secret, 'postgres')));
  for (const service of ['proxy', 'grafana', 'rabbitmq']) {
    assert.match(first.output, new RegExp(`${service}: the login works`));
  }
  assert.match(first.output, /created the administrator of Nginx Proxy Manager/);
  const { logins } = JSON.parse(readFileSync(device.service('config-ui', 'logins.json'), 'utf8'));
  for (const value of [secret, NEW_DEVICE.BACKUP_PASSWORD, ...logins.map(({ password }) => password)]) {
    assert.ok(!first.output.includes(value));
  }
  const files = () =>
    readdirSync(device.at('services'), { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => [entry.name, readFileSync(join(entry.parentPath, entry.name), 'utf8')]);
  const before = files();

  assert.equal((await device.start(NEW_DEVICE)).code, 0);
  assert.equal(device.mainSecret(), secret);
  assert.deepEqual(files(), before);

  unlinkSync(device.at('main-secret', 'main-secret'));
  const lost = await device.start(NEW_DEVICE);
  assert.equal(lost.code, 1);
  assert.match(lost.output, /The main secret of this device is missing/);
  assert.equal(existsSync(device.at('main-secret', 'main-secret')), false);
});

test('a first start that was interrupted keeps the passwords its owner chose', async (t) => {
  // PostgreSQL creates its files, but the setup does not get to its end.
  const device = await createDevice(t, { verifier: scramVerifier('not up yet') });
  const variables = { ...NEW_DEVICE, GF_SECURITY_ADMIN_PASSWORD: 'chosen by the owner' };
  assert.equal((await device.start(variables)).code, 1);
  mkdirSync(device.at('volumes', 'postgres', '18', 'docker'), { recursive: true });
  writeFileSync(device.at('volumes', 'postgres', '18', 'docker', 'PG_VERSION'), '18\n');
  const verifier = scramVerifier(derivePassword(device.mainSecret(), 'postgres'));
  writeFileSync(device.at('database.json'), JSON.stringify({ verifier }));

  const { code, output } = await device.start(variables);

  assert.equal(code, 0, output);
  assert.doesNotMatch(output, /earlier release|no longer needed/);
  assert.match(readFileSync(device.service('grafana', 'env'), 'utf8'), /='chosen by the owner'/);
  assert.equal(existsSync(device.at('volumes', 'backup-state', 'before-update')), false);
});

test('an update that cannot save the database first changes nothing', async (t) => {
  const device = await createDevice(t, { verifier: scramVerifier('change-me'), converted: false, dumpFails: true });
  addEarlierData(device);
  const { code, output } = await device.start({});
  assert.equal(code, 1);
  assert.match(output, /could not be saved before the update \(pg_dump: error: No space left on device\)/);
  assert.ok(device.accepts('change-me'));
  assert.equal(existsSync(device.service('attraccess', 'env')), false);
});

test('an update replaces the earlier passwords and names the variables to delete', async (t) => {
  const session = sessionSecretKeyring(EARLIER_SESSION_SECRET).content;
  const server = (id, name, host, password) => ({ id, name, host, username: 'attraccess', password });
  const foreign = encryptToken(mainKeyring(createMainSecret()).content, 'old');
  const device = await createDevice(t, {
    verifier: scramVerifier('earlier-database'),
    converted: false,
    servers: [
      server(1, 'own', 'rabbitmq', encryptToken(session, 'old')),
      server(2, 'plain', 'SPACE.example.org', 'old'),
      server(3, 'other', 'broker.example.com', 'old'),
      server(4, 'foreign', 'proxy', foreign),
    ],
  });
  addEarlierData(device);
  const variables = {
    ATTRACCESS_BASE_DOMAIN: 'space.example.org',
    POSTGRES_PASSWORD: 'earlier-database',
    GF_SECURITY_ADMIN_PASSWORD: 'earlier-grafana',
  };

  const update = await device.start(variables);

  assert.equal(update.code, 0, update.output);
  const secret = device.mainSecret();
  assert.ok(device.accepts(derivePassword(secret, 'postgres')));
  const dump = device.at('volumes', 'backup-state', 'before-update', 'attraccess.dump');
  assert.notEqual(readFileSync(dump, 'utf8'), device.database().verifier);
  const [own, plain, other, unreadable] = device.database().servers.map(({ password }) => password);
  assert.equal(decryptToken(session, own), derivePassword(secret, 'rabbitmq'));
  assert.deepEqual([plain, other, unreadable], [derivePassword(secret, 'rabbitmq'), 'old', foreign]);
  assert.match(update.output, /"foreign" in Attraccess cannot be read/);
  assert.match(update.output, /were not changed: other\./);
  assert.match(update.output, /delete them: POSTGRES_PASSWORD, GF_SECURITY_ADMIN_PASSWORD\./);
  for (const service of ['proxy', 'grafana', 'rabbitmq']) {
    assert.match(update.output, new RegExp(`${service}: the login works`));
  }
  assert.ok(!update.output.includes('earlier-database'));

  // Still set: named again, and still not used.
  const again = await device.start(variables);
  assert.equal(again.code, 0, again.output);
  assert.match(again.output, /delete them: POSTGRES_PASSWORD, GF_SECURITY_ADMIN_PASSWORD\./);
  assert.ok(device.accepts(derivePassword(secret, 'postgres')));

  // Another value is a password of the operator, and this one is wrong. (Attraccess has converted its data by now.)
  writeFileSync(device.at('database.json'), JSON.stringify({ ...device.database(), converted: true }));
  const wrong = await device.start({ ...variables, POSTGRES_PASSWORD: 'not-the-password' });
  assert.equal(wrong.code, 1);
  assert.match(wrong.output, /is not the password of the database on this device/);
  assert.ok(device.accepts(derivePassword(secret, 'postgres')));
});

test('a damaged file of a tool holds back that tool only, and a later start catches up', async (t) => {
  const device = await createDevice(t, { verifier: scramVerifier('change-me'), converted: false });
  addEarlierData(device);
  const grafana = device.at('volumes', 'grafana', 'grafana.db');
  const intact = readFileSync(grafana);
  writeFileSync(grafana, 'no database at all, but long enough to be read as one'.repeat(20));

  const { code, output } = await device.start({});
  assert.equal(code, 1);
  assert.match(output, /STOPPED: .* could not be changed: grafana \(ERR_SQLITE_ERROR\)/);
  assert.match(output, /proxy: the login works/);
  assert.ok(existsSync(device.service('attraccess', 'inputs')));
  assert.equal(existsSync(device.service('grafana', 'inputs')), false);
  assert.match(output, /WARNING: the files of these services could not be changed: grafana/);

  writeFileSync(grafana, intact);
  const again = await device.start({});
  assert.equal(again.code, 0, again.output);
  assert.match(again.output, /grafana: the login works/);
});

test('names a damaged file of the main secret', async (t) => {
  const device = await createDevice(t);
  mkdirSync(device.at('main-secret'));
  writeFileSync(device.at('main-secret', 'main-secret'), 'damaged');
  const { code, output } = await device.start(NEW_DEVICE);
  assert.equal(code, 1);
  assert.match(output, /STOPPED: The main secret file in .* is damaged/);
  assert.doesNotMatch(output, /unexpected/);
});

test('a device that went back to its earlier release is updated again', async (t) => {
  const earlier = { verifier: scramVerifier('change-me'), converted: false };
  const device = await createDevice(t, earlier);
  addEarlierData(device);
  assert.equal((await device.start({})).code, 0);
  const secret = device.mainSecret();
  const dump = device.at('volumes', 'backup-state', 'before-update', 'attraccess.dump');
  writeFileSync(dump, 'of the first update');
  // The restore brings the data and logins of the earlier release back, not the files of the setup.
  writeFileSync(device.at('database.json'), JSON.stringify(earlier));
  for (const file of [
    ['grafana', 'grafana.db'],
    ['proxy', 'database.sqlite'],
  ]) {
    unlinkSync(device.at('volumes', ...file));
  }
  addEarlierData(device);

  const again = await device.start({ POSTGRES_PASSWORD: 'change-me', RABBITMQ_DEFAULT_PASS: 'password' });

  assert.equal(again.code, 0, again.output);
  assert.equal(device.mainSecret(), secret);
  assert.ok(device.accepts(derivePassword(secret, 'postgres')));
  assert.equal(readFileSync(dump, 'utf8'), earlier.verifier);
  assert.match(again.output, /delete them: POSTGRES_PASSWORD, RABBITMQ_DEFAULT_PASS\./);
  assert.match(again.output, /restart all services once more/);
  for (const service of ['proxy', 'grafana', 'rabbitmq']) {
    assert.match(again.output, new RegExp(`${service}: the login works`));
  }
  assert.ok(!(await device.start({})).output.includes('went back'));
});

test('an update stops when no known password opens the database', async (t) => {
  const device = await createDevice(t, { verifier: scramVerifier('unknown'), converted: false });
  addEarlierData(device);
  const { code, output } = await device.start({});
  assert.equal(code, 1);
  assert.match(output, /None of the known passwords opens the database/);
  assert.ok(device.accepts('unknown'));
  assert.equal(existsSync(device.service('attraccess', 'env')), false);
});

test('an update reports logins that were removed in the tools', async (t) => {
  const device = await createDevice(t, { verifier: scramVerifier('change-me'), converted: false });
  addEarlierData(device);
  const edit = (path, statement) => {
    const database = new DatabaseSync(device.at('volumes', ...path));
    database.exec(statement);
    database.close();
  };
  edit(['grafana', 'grafana.db'], "UPDATE user SET login = 'renamed'");
  edit(['proxy', 'database.sqlite'], "UPDATE user SET email = 'renamed@example.org'");
  // These logins never work, and the setup would try for two minutes: stopped once the services have their values.
  const { output } = await device.start(
    { GF_SECURITY_ADMIN_USER: 'gone', INITIAL_ADMIN_EMAIL: 'gone@example.org' },
    'every service has its values',
  );
  assert.match(output, /Grafana has no administrator "gone" any more/);
  assert.match(output, /Nginx Proxy Manager has no user "gone@example\.org" any more/);
});

test('a device with SQLite data has to be updated to 2.0.3 first', async (t) => {
  const device = await createDevice(t);
  writeFileSync(device.at('volumes', 'attraccess', 'attraccess.sqlite'), 'data');
  const { code, output } = await device.start(NEW_DEVICE);
  assert.equal(code, 1);
  assert.match(output, /Update it to version 2\.0\.3 first/);
});
