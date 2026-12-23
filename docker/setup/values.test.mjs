import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { test } from 'node:test';
import {
  baseDomainOf,
  derivePassword,
  EARLIER_SECRET_VARIABLES,
  envFile,
  inputsOf,
  loginsOf,
  resolvePasswords,
  SERVICE_VARIABLES,
  serviceEnvironments,
  SetupError,
  refusedLoginAdvice,
} from './lib/values.mjs';

const SECRET = 'a'.repeat(43);

test('derived passwords differ per service, stay the same and are safe in a URL', () => {
  const { passwords } = resolvePasswords({}, SECRET);
  assert.equal(new Set(Object.values(passwords)).size, Object.keys(passwords).length);
  for (const password of Object.values(passwords)) assert.match(password, /^[0-9a-f]{32,64}$/);
  assert.equal(passwords.grafana, derivePassword(SECRET, 'grafana'));
  assert.notEqual(passwords.grafana, derivePassword('b'.repeat(43), 'grafana'));
  assert.ok(passwords.matterSidecar.length >= 32);
});

test('a variable wins over a derived password, an empty one counts as unset', () => {
  const { passwords, sources } = resolvePasswords(
    { GF_SECURITY_ADMIN_PASSWORD: 'my own grafana', RABBITMQ_DEFAULT_PASS: ' ' },
    SECRET,
  );
  assert.equal(passwords.grafana, 'my own grafana');
  assert.equal(sources.grafana, 'variable');
  assert.equal(passwords.rabbitmq, derivePassword(SECRET, 'rabbitmq'));
});

test('a variable of the earlier release is not an override', () => {
  const { sources } = resolvePasswords({ RABBITMQ_DEFAULT_PASS: 'earlier value' }, SECRET, ['RABBITMQ_DEFAULT_PASS']);
  assert.equal(sources.rabbitmq, 'derived');
});

test('refuses values from the repository and values a service cannot use', () => {
  for (const env of [
    { POSTGRES_PASSWORD: 'change-me' },
    { GF_SECURITY_ADMIN_PASSWORD: 'attraccess' },
    { INITIAL_ADMIN_PASSWORD: 'password' },
    { DATABASE_URL: 'postgres://attraccess:change-me@postgres:5432/attraccess' },
    { CONFIG_UI_PASSWORD: 'short' },
    { MATTER_SIDECAR_AUTH_TOKEN: 'too short' },
    { POSTGRES_PASSWORD: 'first value', DATABASE_URL: 'postgres://attraccess:second@postgres:5432/attraccess' },
    { DATABASE_URL: 'mysql://x' },
  ]) {
    assert.throws(() => resolvePasswords(env, SECRET), SetupError, JSON.stringify(env));
  }
});

test('POSTGRES_* build an encoded DATABASE_URL; the URL of another server is kept', () => {
  const own = resolvePasswords({ POSTGRES_PASSWORD: 'p@ss/w:rd', POSTGRES_USER: 'me', POSTGRES_DB: 'data' }, SECRET);
  assert.equal(own.databaseUrl, 'postgres://me:p%40ss%2Fw%3Ard@postgres:5432/data');
  const other = resolvePasswords({ DATABASE_URL: 'postgres://u:p@db.example.org/x' }, SECRET);
  assert.equal(other.databaseUrl, 'postgres://u:p@db.example.org/x');
  assert.equal(other.ownDatabase, false);
});

test('the base domain is a host name only', () => {
  assert.equal(baseDomainOf({ ATTRACCESS_BASE_DOMAIN: ' Makerspace.Example.org ' }), 'makerspace.example.org');
  assert.equal(baseDomainOf({ ATTRACCESS_BASE_DOMAIN: '' }), undefined);
  for (const value of [
    'https://a.example.org',
    'a.example.org:443',
    '*.example.org',
    'example',
    'a.org/x',
    '10.0.0.1',
  ]) {
    assert.throws(() => baseDomainOf({ ATTRACCESS_BASE_DOMAIN: value }), /host name only/, value);
  }
});

test('hashes the variables like the start commands of the services do', () => {
  const env = {
    POSTGRES_USER: 'x',
    DATABASE_URL: "postgres://a:b'c@postgres/x",
    POSTGRES_PASSWORD: 'ä $HOME "q"',
    POSTGRES_DB: '',
    OTHER: '1',
  };
  // Base64 often ends with "=": such a value counts, only an empty one does not.
  env.POSTGRES_PASSWORD += '==';
  const names = SERVICE_VARIABLES.backup;
  const shell = `env | grep -E '^(${names.join('|')})=.' | LC_ALL=C sort | { sha256sum || shasum -a 256; } 2>/dev/null`;
  const expected = execFileSync('sh', ['-c', shell], { env: { ...env, PATH: process.env.PATH }, encoding: 'utf8' });
  assert.equal(inputsOf(env, names), expected);
});

test('a service waits for every variable that changes its values', () => {
  const variables = {
    ...Object.fromEntries(EARLIER_SECRET_VARIABLES.map((name) => [name, `a value for ${name}`.replaceAll(' ', '-')])),
    ATTRACCESS_BASE_DOMAIN: 'other.example.org',
    DATABASE_URL: 'postgres://a:b@elsewhere/x',
    DNS_LOCAL_DOMAIN: 'lan',
    GF_SECURITY_ADMIN_USER: 'me',
    GF_SERVER_ROOT_URL: 'https://g.example.org/',
    HETZNER_RECORD_NAME: 'record.example.org',
    INITIAL_ADMIN_EMAIL: 'me@example.org',
    MATTER_SIDECAR_AUTH_TOKEN: 'm'.repeat(32),
    POSTGRES_DB: 'db',
    POSTGRES_USER: 'user',
  };
  const filesWith = (env) =>
    serviceEnvironments(env, {
      ...resolvePasswords(env, SECRET),
      domain: baseDomainOf(env) ?? 'a.example.org',
      leftover: [],
    });
  const before = filesWith({});
  for (const [name, value] of Object.entries(variables)) {
    for (const [service, values] of Object.entries(filesWith({ [name]: value }))) {
      if (envFile(values) === envFile(before[service])) continue;
      assert.ok(SERVICE_VARIABLES[service].includes(name), `${service} depends on ${name}`);
    }
  }
});

test('an environment file survives every character', () => {
  const value = `a'b"c$HOME \`x\` \\ é`;
  const script = `${envFile({ VALUE: value, GONE: null, SKIPPED: undefined })}printf '%s|%s' "$VALUE" "\${GONE-unset}"`;
  assert.equal(execFileSync('sh', ['-c', script], { env: { GONE: 'x' }, encoding: 'utf8' }), `${value}|unset`);
});

test('Nginx Proxy Manager never gets its password, because it would log it', () => {
  const resolved = resolvePasswords({ INITIAL_ADMIN_PASSWORD: 'a password of mine' }, SECRET);
  const { proxy } = serviceEnvironments({}, { ...resolved, domain: 'a.example.org', leftover: [] });
  assert.equal(envFile(proxy), 'unset INITIAL_ADMIN_EMAIL\nunset INITIAL_ADMIN_PASSWORD\n');
});

test('addresses follow the base domain unless a variable names them', () => {
  const resolved = resolvePasswords({}, SECRET);
  const derived = serviceEnvironments({}, { ...resolved, domain: 'a.example.org', leftover: [] });
  assert.equal(derived.grafana.GF_SERVER_ROOT_URL, 'https://grafana.a.example.org/');
  assert.equal(derived['config-ui'].DNS_LOCAL_DOMAIN, 'a.example.org');
  const own = serviceEnvironments({ DNS_LOCAL_DOMAIN: 'lan' }, { ...resolved, domain: 'a.example.org', leftover: [] });
  assert.equal(own['config-ui'].DNS_LOCAL_DOMAIN, 'lan');
  const without = serviceEnvironments({}, { ...resolved, domain: undefined, leftover: [] });
  assert.equal(without.grafana.GF_SERVER_ROOT_URL, undefined);
});

test('the lookup command learns which password is a variable', () => {
  const env = { GF_SECURITY_ADMIN_PASSWORD: 'my own grafana' };
  const logins = loginsOf(env, { ...resolvePasswords(env, SECRET), domain: 'a.example.org' });
  assert.deepEqual(logins[0], {
    name: 'Grafana',
    url: 'https://grafana.a.example.org',
    user: 'admin',
    password: 'my own grafana',
    source: 'variable',
    variable: 'GF_SECURITY_ADMIN_PASSWORD',
  });
  assert.equal(logins[2].source, 'derived');
});

test('every service gets the values it needs, and both sides of a login get the same', () => {
  const resolved = resolvePasswords({}, SECRET);
  const files = serviceEnvironments({}, { ...resolved, domain: 'a.example.org', leftover: ['POSTGRES_PASSWORD'] });
  // PostgreSQL is released earlier than the others, with its password alone.
  assert.deepEqual(['postgres', ...Object.keys(files)].sort(), Object.keys(SERVICE_VARIABLES).sort());
  const url = `postgres://attraccess:${derivePassword(SECRET, 'postgres')}@postgres:5432/attraccess`;
  assert.equal(files.attraccess.DATABASE_URL, url);
  assert.equal(files.backup.DATABASE_URL, url);
  assert.equal(files.attraccess.ATTRACCESS_LEFTOVER_VARIABLES, 'POSTGRES_PASSWORD');
  assert.equal(files.rabbitmq.RABBITMQ_DEFAULT_PASS, resolved.passwords.rabbitmq);
  assert.equal(files.grafana.GF_SECURITY_ADMIN_PASSWORD, resolved.passwords.grafana);
  assert.equal(files['config-ui'].PROXY_ADMIN_PASSWORD, resolved.passwords.proxy);
  assert.equal(files['matter-sidecar'].MATTER_SIDECAR_AUTH_TOKEN, resolved.passwords.matterSidecar);
  assert.equal(files.attraccess.MATTER_SIDECAR_AUTH_TOKEN, resolved.passwords.matterSidecar);
});

test('a refused login names the variables that help, also for a renamed administrator', () => {
  assert.match(refusedLoginAdvice('grafana', 'admin'), /GF_SECURITY_ADMIN_PASSWORD .*"admin" .*GF_SECURITY_ADMIN_USER/);
  assert.match(refusedLoginAdvice('proxy', 'me@example.org'), /INITIAL_ADMIN_PASSWORD .*INITIAL_ADMIN_EMAIL/);
  assert.doesNotMatch(refusedLoginAdvice('rabbitmq', 'attraccess'), /renamed/);
});
