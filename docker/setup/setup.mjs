// The setup of a balena device, on every start (README.md): main secret, passwords, updates of earlier releases.
// Every step may run again: after a power loss the next start finds the same main secret and finishes the rest.
import { chownSync, mkdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  ensureMainSecret,
  keyringOf,
  readMainSecret,
  readPreviousSecrets,
  rememberPreviousSecret,
} from '../../apps/api/scripts/lib/main-secret.mjs';
import { fingerprint, matchesFingerprint } from './lib/fingerprint.mjs';
import {
  devicePaths,
  forgetUpdate,
  inspectDevice,
  isWaiting,
  markManaged,
  readServiceFile,
  readState,
  releaseService,
  writeServiceFile,
  writeState,
} from './lib/device.mjs';
import { applyDatabasePassword, canLogIn, dumpBeforeUpdate, sql } from './lib/postgres.mjs';
import {
  checkLogin,
  createProxyAdmin,
  ensureProxyAdmin,
  RABBITMQ_SCRIPT,
  setGrafanaPassword,
  setProxyPassword,
  updateMqttServers,
  updateZigbee2mqtt,
} from './lib/tools.mjs';
import {
  baseDomainOf,
  databaseUrlOf,
  databaseUser,
  derivePassword,
  DOCS_URL,
  EARLIER_POSTGRES_PASSWORD,
  EARLIER_SECRET_VARIABLES,
  EARLIER_SESSION_SECRET,
  envFile,
  grafanaUser,
  inputsOf,
  loginsOf,
  ownDatabaseUrl,
  PASSWORD_VARIABLES,
  proxyEmail,
  RABBITMQ_USER,
  read,
  resolvePasswords,
  SERVICE_VARIABLES,
  serviceEnvironments,
  SetupError,
  UPDATE_DOCS_URL,
} from './lib/values.mjs';

const env = process.env;
const paths = devicePaths(env);
const log = (message) => console.log(`setup: ${message}`);

/** What this start works with, decided before anything changes. */
async function prepare() {
  const device = inspectDevice(paths);
  const domain = baseDomainOf(env);
  if (device.sqlite) {
    throw new SetupError(
      'This device still keeps its data in SQLite. Update it to version 2.0.3 first, let it start once, and then to ' +
        `this version. Nothing was changed. More: ${UPDATE_DOCS_URL}`,
    );
  }
  const state = readState(paths);
  let managed = state !== null || device.managed;
  const stored = readMainSecret(paths.mainSecret);
  if (!stored && managed) {
    throw new SetupError(
      'The main secret of this device is missing, but its data was written with one. Restore a backup (it contains ' +
        `the main secret). No new one was created. More: ${DOCS_URL}`,
    );
  }
  if (!device.postgres && !managed) requireVariables(domain);
  const wentBack = device.postgres && managed && (await hasGoneBack(state, stored));
  if (wentBack) managed = false;
  const updating = device.postgres && !managed;
  return {
    device,
    domain,
    state,
    updating,
    wentBack,
    leftover: leftoverVariables(state, updating),
    stored,
  };
}

/**
 * True when the device went back to its earlier release after an update: its database has the earlier password and data
 * again, while the files of this setup are still there. A database on another server only tells by its data.
 */
async function hasGoneBack(state, stored) {
  const variable = databaseUrlOf(env);
  if (variable && !variable.own) return isEarlierData(variable.value).catch(() => false);
  // PostgreSQL waits for its values too. With data it ignores the password.
  release('postgres', { POSTGRES_PASSWORD: derivePassword(stored, 'postgres') });
  const own = [state?.postgresPassword, derivePassword(stored, 'postgres')];
  const earlier = [read(env, 'POSTGRES_PASSWORD'), variable?.password, EARLIER_POSTGRES_PASSWORD];
  for (const password of [...new Set([...own, ...earlier])].filter(Boolean)) {
    const url = ownDatabaseUrl(env, password);
    if (await canLogIn(url, { log })) return !own.includes(password) && (await isEarlierData(url));
  }
  return false;
}

function requireVariables(domain) {
  const missing = [];
  if (!domain) missing.push('ATTRACCESS_BASE_DOMAIN');
  if (!/^(true|1|yes)$/i.test(read(env, 'BACKUP_DISABLED') ?? '')) {
    missing.push(...['BACKUP_REPOSITORY', 'BACKUP_PASSWORD'].filter((name) => !read(env, name)));
  }
  if (missing.length === 0) return;
  throw new SetupError(
    `This new device is missing ${missing.join(', ')}. Set ${missing.length > 1 ? 'them' : 'it'} as device variables` +
      `${missing.length > 1 || domain ? ' (BACKUP_DISABLED=true runs without backups on purpose)' : ''}. ` +
      `Attraccess starts afterwards. More: ${DOCS_URL}`,
  );
}

/**
 * Password variables of the earlier release that are still set, as { name: fingerprint of the value }. Their
 * passwords were replaced. One that was deleted once, or has a new value, is an ordinary override from then on.
 */
function leftoverVariables(state, updating) {
  if (!updating) {
    return Object.fromEntries(
      Object.entries(state?.leftover ?? {}).filter(
        ([name, value]) => read(env, name) && matchesFingerprint(read(env, name), value),
      ),
    );
  }
  const elsewhere = databaseUrlOf(env)?.own === false;
  return Object.fromEntries(
    EARLIER_SECRET_VARIABLES.filter((name) => read(env, name) && !(name === 'DATABASE_URL' && elsewhere)).map(
      (name) => [name, fingerprint(read(env, name))],
    ),
  );
}

/** The main secret. Its folder belongs to the user Attraccess runs as (Dockerfile, APP_UID). */
function mainSecret(stored) {
  if (stored) return stored;
  mkdirSync(paths.mainSecret, { recursive: true, mode: 0o700 });
  if (process.getuid?.() === 0) chownSync(paths.mainSecret, 10001, 10001);
  log('creating the main secret of this device');
  return ensureMainSecret(paths.mainSecret);
}

const previousPassword = (service, name) =>
  new RegExp(`^export ${name}='([^']*)'$`, 'm').exec(readServiceFile(paths, service, 'env') ?? '')?.[1];

async function setUpDatabase({ resolved, updating, state }) {
  const urlFor = (password) => ownDatabaseUrl(env, password);
  const variable = databaseUrlOf(env);
  const candidates = [
    state.postgresPassword,
    previousPassword('postgres', 'POSTGRES_PASSWORD'),
    ...(updating
      ? [read(env, 'POSTGRES_PASSWORD'), variable?.own && variable.password, EARLIER_POSTGRES_PASSWORD]
      : []),
    ...readPreviousSecrets(paths.mainSecret)
      .filter(({ kind }) => kind === 'main')
      .map((entry) => derivePassword(entry.secret, 'postgres')),
  ];
  // The password of a new database. An existing one ignores it.
  release('postgres', { POSTGRES_PASSWORD: resolved.passwords.postgres });

  const beforeChange = async (url) => {
    if (updating && (await dumpBeforeUpdate(url, paths.dump))) log('saved the database before the update');
  };
  if (!resolved.ownDatabase) {
    if (updating) {
      await dumpBeforeUpdate(resolved.databaseUrl, paths.dump).catch((error) =>
        log(`WARNING: ${error.message} DATABASE_URL names another server: save that database yourself.`),
      );
    }
    return;
  }
  await applyDatabasePassword({
    urlFor,
    user: databaseUser(env),
    password: resolved.passwords.postgres,
    fixed: resolved.sources.postgres === 'variable',
    candidates,
    beforeChange,
    log,
  });
}

function release(service, values) {
  releaseService(paths, service, envFile(values), inputsOf(env, SERVICE_VARIABLES[service]));
}

/** Logins that live in files of their service: changed while the service still waits for its values. */
function setUpFiles({ resolved, domain, environments }) {
  const waits = (service) =>
    isWaiting(paths, service, envFile(environments[service]), inputsOf(env, SERVICE_VARIABLES[service]));
  const device = inspectDevice(paths);
  if (device.grafana && waits('grafana')) {
    const user = grafanaUser(env);
    if (!setGrafanaPassword(paths.grafanaDatabase, user, resolved.passwords.grafana)) {
      log(
        `WARNING: Grafana has no administrator "${user}" any more. None was created; use the login you set up there.`,
      );
    }
  }
  if (device.proxy && waits('proxy')) {
    const email = proxyEmail(env);
    if (setProxyPassword(paths.proxyDatabase, email, resolved.passwords.proxy) === 'missing') {
      log(
        `WARNING: Nginx Proxy Manager has no user "${email}" any more. None was created. Proxy hosts are only created ` +
          'automatically with that user; set INITIAL_ADMIN_EMAIL and INITIAL_ADMIN_PASSWORD to your login to use it.',
      );
    }
  }
  if (waits('zigbee2mqtt') && updateZigbee2mqtt(paths.zigbee, RABBITMQ_USER, resolved.passwords.rabbitmq, domain)) {
    log('Zigbee2MQTT uses the new RabbitMQ password');
  }
}

async function setUpAttraccess({ resolved, secret, domain }) {
  const earlier = await isEarlierData(resolved.databaseUrl);
  // Devices that never set AUTH_SESSION_SECRET used the value of the environment file.
  if (earlier && !read(env, 'AUTH_SESSION_SECRET')) {
    rememberPreviousSecret(paths.mainSecret, { kind: 'session-secret', secret: EARLIER_SESSION_SECRET });
  }
  const session = read(env, 'AUTH_SESSION_SECRET');
  const keyrings = [
    { kind: 'main', secret },
    ...readPreviousSecrets(paths.mainSecret),
    ...(session ? [{ kind: 'session-secret', secret: session }] : []),
  ].map(keyringOf);
  const servers = await updateMqttServers({
    databaseUrl: resolved.databaseUrl,
    schema: read(env, 'DATABASE_SCHEMA'),
    user: RABBITMQ_USER,
    password: resolved.passwords.rabbitmq,
    domain,
    keyrings,
  });
  for (const name of servers.updated) log(`the MQTT server "${name}" in Attraccess uses the new RabbitMQ password`);
  for (const name of servers.unreadable) {
    log(`WARNING: the password of the MQTT server "${name}" in Attraccess cannot be read; enter it again there.`);
  }
  if (servers.elsewhere.length > 0) {
    log(
      `note: these MQTT servers in Attraccess use a user "${RABBITMQ_USER}" on another address and were not changed: ` +
        `${servers.elsewhere.join(', ')}. If one of them is this device, enter the new password there.`,
    );
  }
}

/** True for a database an earlier release wrote and this one has not converted yet. */
async function isEarlierData(databaseUrl) {
  const schema = read(env, 'DATABASE_SCHEMA');
  const path = schema ? `SET search_path TO "${schema.replaceAll('"', '""')}"; ` : '';
  const exists = await sql(databaseUrl, `${path}SELECT to_regclass('setting') IS NOT NULL;`);
  if (exists !== 't') return false;
  return (
    (await sql(
      databaseUrl,
      `${path}SELECT NOT EXISTS (SELECT 1 FROM "setting" WHERE "parent" = 'system' AND "key" = 'main_secret_check');`,
    )) === 't'
  );
}

const proxyTarget = () => ({ baseUrl: env.SETUP_PROXY_URL || 'http://proxy:81', user: proxyEmail(env) });

/** After the services started: a real login everywhere. Problems are reported, they never stop Attraccess. */
async function verify({ resolved, updating }) {
  const targets = {
    proxy: { ...proxyTarget(), earlier: 'password' },
    grafana: { baseUrl: env.SETUP_GRAFANA_URL || 'http://grafana:3001', user: grafanaUser(env), earlier: 'attraccess' },
    rabbitmq: { baseUrl: env.SETUP_RABBITMQ_URL || 'http://rabbitmq:15672', user: RABBITMQ_USER, earlier: 'password' },
  };
  await Promise.all(
    Object.entries(targets).map(async ([name, target]) => {
      const password = resolved.passwords[name];
      if (await waitForLogin(name, { ...target, password })) {
        log(`${name}: the login works`);
        if (updating) await expectEarlierRefused(name, target, password);
      } else {
        log(
          `WARNING: ${name}: the login of this device does not work. If the password was changed there, set ` +
            `${PASSWORD_VARIABLES[name]} to the one you want: the device then uses it.`,
        );
      }
    }),
  );
}

/** Grafana locks a user after five wrong logins in five minutes, and the owner may have changed the password there. */
const ALLOWED_REFUSALS = { grafana: 3 };

async function waitForLogin(name, target) {
  const until = Date.now() + 10 * 60_000;
  const allowed = ALLOWED_REFUSALS[name] ?? 24;
  for (let refused = 0; Date.now() < until && refused < allowed; await sleep(5000)) {
    try {
      if (name === 'proxy' && (await createProxyAdmin(target.baseUrl, target.user, target.password))) {
        log('created the administrator of Nginx Proxy Manager');
      }
      if (await checkLogin(name, target)) return true;
      refused++;
    } catch {
      // Not up yet.
    }
  }
  return false;
}

async function expectEarlierRefused(name, target, password) {
  if (target.earlier === password) return;
  const works = await checkLogin(name, { ...target, password: target.earlier }).catch(() => false);
  if (works) log(`WARNING: ${name}: the earlier password still works`);
}

async function main() {
  const { device, domain, state, updating, wentBack, leftover, stored } = await prepare();
  const leftoverNames = Object.keys(leftover);
  if (updating) log(`this device runs an earlier release: updating its passwords. More: ${UPDATE_DOCS_URL}`);
  // Judged with a throwaway secret first: a wrong variable stops the setup before anything is written.
  resolvePasswords(env, 'check', leftoverNames);
  if (wentBack) forgetUpdate(paths);
  const secret = mainSecret(stored);
  const resolved = resolvePasswords(env, secret, leftoverNames);
  const current = { device, resolved, secret, domain, updating };

  // Before PostgreSQL creates its files: from then on a start without a state would take this device for one of an
  // earlier release and replace the passwords its owner chose.
  if (!current.device.postgres && !state) {
    writeState(paths, { postgresPassword: resolved.passwords.postgres, backupPassword: null, leftover: {} });
  }
  await setUpDatabase({ ...current, state: state ?? {} });
  const environments = serviceEnvironments(env, { ...resolved, domain, leftover: leftoverNames });
  current.environments = environments;
  setUpFiles(current);
  await setUpAttraccess(current);

  writeServiceFile(paths, 'rabbitmq', 'keep-password.sh', RABBITMQ_SCRIPT);
  const backupPassword = read(env, 'BACKUP_PASSWORD') ?? state?.backupPassword ?? null;
  writeServiceFile(
    paths,
    'config-ui',
    'logins.json',
    `${JSON.stringify({ logins: loginsOf(env, { ...resolved, domain }), backupPassword }, null, 2)}\n`,
  );
  // Before the services start: from here on the values above are the ones of this device.
  // The state comes first: a marker without it would make the replaced variables look like overrides.
  writeState(paths, { postgresPassword: resolved.passwords.postgres, backupPassword, leftover });
  markManaged(paths, secret);
  for (const [service, values] of Object.entries(environments)) release(service, values);
  log('every service has its values');
  if (leftoverNames.length > 0) {
    log(
      `these variables are no longer needed, delete them: ${leftoverNames.join(', ')}. They may be device or fleet ` +
        `variables; a fleet variable only when every device of the fleet is updated. More: ${UPDATE_DOCS_URL}`,
    );
  }
  await verify(current);
  if (wentBack) log('this device had gone back to an earlier release: restart all services once more');
  await ensureProxyAdmin(proxyTarget(), resolved.passwords.proxy, { log });
  log('done');
}

main().catch((error) => {
  // Only messages of this setup: an error of a tool may quote its input.
  if (error instanceof SetupError) log(`STOPPED: ${error.message}`);
  else
    log(
      `STOPPED by an unexpected error (${error.code ?? error.name}) at ${(error.stack ?? '')
        .split('\n')
        .find((line) => line.includes('/docker/setup/'))
        ?.trim()}`,
    );
  process.exitCode = 1;
});
