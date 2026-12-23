// The values of a device: which variables an operator may set, what is derived from the main secret, and what each
// service gets. No I/O here.
import { createHash } from 'node:crypto';
import { deriveKey } from '../../../apps/api/scripts/lib/main-secret.mjs';

/** A setup that cannot go on. Nothing was changed; the message names what the operator has to do. */
export class SetupError extends Error {}

export const DOCS_URL = 'https://docs.attraccess.com/#/en/installation/balena-setup';
export const UPDATE_DOCS_URL = 'https://docs.attraccess.com/#/en/installation/balena-update';

/** Labels are fixed: another label means another password on every device. */
const LABELS = {
  postgres: 'attraccess/v1/balena/postgres',
  grafana: 'attraccess/v1/balena/grafana',
  rabbitmq: 'attraccess/v1/balena/rabbitmq',
  proxy: 'attraccess/v1/balena/proxy',
  configUi: 'attraccess/v1/balena/config-ui',
  tools: 'attraccess/v1/balena/tools',
  matterSidecar: 'attraccess/v1/balena/matter-sidecar',
};
export const PASSWORDS = Object.keys(LABELS);

/** Hex: safe in URLs, shell, YAML and on every keyboard. */
export function derivePassword(mainSecret, name) {
  return deriveKey(mainSecret, LABELS[name], name === 'matterSidecar' ? 32 : 16).toString('hex');
}

/** The variable that overrides a derived password, and what earlier releases used without it. */
export const PASSWORD_VARIABLES = {
  postgres: 'POSTGRES_PASSWORD',
  grafana: 'GF_SECURITY_ADMIN_PASSWORD',
  rabbitmq: 'RABBITMQ_DEFAULT_PASS',
  proxy: 'INITIAL_ADMIN_PASSWORD',
  configUi: 'CONFIG_UI_PASSWORD',
  matterSidecar: 'MATTER_SIDECAR_AUTH_TOKEN',
};

/** The tools whose administrator the owner can rename. */
const USER_VARIABLES = { grafana: 'GF_SECURITY_ADMIN_USER', proxy: 'INITIAL_ADMIN_EMAIL' };

/** What to do about a tool that refuses the login of this device. */
export function refusedLoginAdvice(name, user) {
  const password =
    `If the password was changed there, set ${PASSWORD_VARIABLES[name]} to the one you want: ` +
    'the device then uses it.';
  if (!USER_VARIABLES[name]) return password;
  return `${password} If the user "${user}" was renamed, set ${USER_VARIABLES[name]} to its new name.`;
}

/** Variables that carried a password in earlier releases. The update replaces those passwords. */
export const EARLIER_SECRET_VARIABLES = [
  ...Object.values(PASSWORD_VARIABLES),
  'DATABASE_URL',
  // In the environment file of earlier releases, read by no service.
  'GRAFANA_ADMIN_PASSWORD',
];

/** Values from the repository, of this and earlier releases: never a password of a device. */
const EXAMPLE_VALUES = new Set([
  'super-secret',
  'change-me',
  'change-me-before-deploying',
  'changeme',
  'password',
  'attraccess',
  'admin',
]);
export const EARLIER_POSTGRES_PASSWORD = 'change-me';
export const EARLIER_SESSION_SECRET = 'super-secret';
/** What the tools of earlier releases used without a variable. */
export const EARLIER_TOOL_PASSWORDS = { grafana: 'attraccess', proxy: 'password', rabbitmq: 'password' };

/** Empty counts as unset. */
export function read(env, name) {
  const value = env[name]?.trim();
  return value ? value : undefined;
}

export function baseDomainOf(env) {
  const value = read(env, 'ATTRACCESS_BASE_DOMAIN');
  if (value === undefined) return undefined;
  const domain = value.toLowerCase();
  const label = '[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?';
  if (domain.length > 240 || !new RegExp(`^(?:${label}\\.)+[a-z][a-z0-9-]*[a-z0-9]$`).test(domain)) {
    throw new SetupError(
      'ATTRACCESS_BASE_DOMAIN must be a host name only, for example makerspace.example.org - without https://, port, ' +
        'path or "*.".',
    );
  }
  return domain;
}

function parseDatabaseUrl(value) {
  try {
    const url = new URL(value);
    if (!['postgres:', 'postgresql:'].includes(url.protocol)) throw new Error('scheme');
    return url;
  } catch {
    throw new SetupError('DATABASE_URL is not a valid connection URL (postgres://user:password@host:5432/database).');
  }
}

const decoded = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/** DATABASE_URL as { own, password }: `own` is the PostgreSQL service of the device. */
export function databaseUrlOf(env) {
  const value = read(env, 'DATABASE_URL');
  if (value === undefined) return undefined;
  const url = parseDatabaseUrl(value);
  return { value, own: url.hostname === 'postgres', password: decoded(url.password) || undefined };
}

function refuseExample(name, value) {
  if (value !== undefined && EXAMPLE_VALUES.has(value.toLowerCase())) {
    throw new SetupError(
      `${name} still has the value of an example. Delete the variable (the device then uses its own password) or set ` +
        'a password of your own.',
    );
  }
}

/**
 * The passwords of this device. `leftover` names variables of an earlier release whose values were replaced: they do
 * not count as overrides. Returns { passwords, sources, databaseUrl, ownDatabase }.
 */
export function resolvePasswords(env, mainSecret, leftover = []) {
  const variable = (name) => (leftover.includes(name) ? undefined : read(env, name));
  const passwords = {};
  const sources = {};
  for (const name of PASSWORDS) {
    const variableName = PASSWORD_VARIABLES[name];
    const own = variableName && variable(variableName);
    if (own) refuseExample(variableName, own);
    passwords[name] = own ?? derivePassword(mainSecret, name);
    sources[name] = own ? 'variable' : 'derived';
  }
  checkLengths(passwords, sources);

  const database = databaseUrlOf(env);
  if (database && !database.own) return { passwords, sources, databaseUrl: database.value, ownDatabase: false };
  if (database && !leftover.includes('DATABASE_URL') && database.password) {
    refuseExample('The password in DATABASE_URL', database.password);
    if (sources.postgres === 'variable' && passwords.postgres !== database.password) {
      throw new SetupError('POSTGRES_PASSWORD and the password in DATABASE_URL differ. Delete DATABASE_URL.');
    }
    passwords.postgres = database.password;
    sources.postgres = 'variable';
  }
  return { passwords, sources, databaseUrl: ownDatabaseUrl(env, passwords.postgres), ownDatabase: true };
}

function checkLengths(passwords, sources) {
  if (sources.configUi === 'variable' && passwords.configUi.length < 12) {
    throw new SetupError('CONFIG_UI_PASSWORD needs at least 12 characters.');
  }
  if (sources.proxy === 'variable' && passwords.proxy.length < 8) {
    throw new SetupError('INITIAL_ADMIN_PASSWORD needs at least 8 characters.');
  }
  if (sources.matterSidecar === 'variable' && !/^[\x21-\x7e]{32,512}$/.test(passwords.matterSidecar)) {
    throw new SetupError('MATTER_SIDECAR_AUTH_TOKEN needs 32 to 512 printable characters without spaces.');
  }
  for (const [name, value] of Object.entries(passwords)) {
    if (/[\r\n\0]/.test(value)) throw new SetupError(`${PASSWORD_VARIABLES[name]} must be a single line.`);
  }
}

export const databaseUser = (env) => read(env, 'POSTGRES_USER') ?? 'attraccess';
export const databaseName = (env) => read(env, 'POSTGRES_DB') ?? databaseUser(env);

export function ownDatabaseUrl(env, password) {
  const user = encodeURIComponent(databaseUser(env));
  return `postgres://${user}:${encodeURIComponent(password)}@postgres:5432/${encodeURIComponent(databaseName(env))}`;
}

/**
 * The variables each service depends on. Its start command in docker-compose.balena.yml hashes the same names and
 * waits until the setup has handled exactly these values (scripts/checks/balena-setup-gate.mjs compares the lists).
 */
export const SERVICE_VARIABLES = {
  postgres: ['DATABASE_URL', 'POSTGRES_PASSWORD'],
  attraccess: [...EARLIER_SECRET_VARIABLES, 'ATTRACCESS_BASE_DOMAIN', 'POSTGRES_DB', 'POSTGRES_USER'].sort(),
  backup: ['DATABASE_URL', 'POSTGRES_DB', 'POSTGRES_PASSWORD', 'POSTGRES_USER'],
  grafana: ['ATTRACCESS_BASE_DOMAIN', 'GF_SECURITY_ADMIN_PASSWORD', 'GF_SECURITY_ADMIN_USER', 'GF_SERVER_ROOT_URL'],
  proxy: ['INITIAL_ADMIN_EMAIL', 'INITIAL_ADMIN_PASSWORD'],
  rabbitmq: ['RABBITMQ_DEFAULT_PASS'],
  zigbee2mqtt: ['RABBITMQ_DEFAULT_PASS'],
  'matter-sidecar': ['MATTER_SIDECAR_AUTH_TOKEN'],
  'config-ui': [
    'CONFIG_UI_PASSWORD',
    'DNS_LOCAL_DOMAIN',
    'ATTRACCESS_BASE_DOMAIN',
    'HETZNER_RECORD_NAME',
    'BACKUP_PASSWORD',
    'INITIAL_ADMIN_EMAIL',
    'INITIAL_ADMIN_PASSWORD',
  ],
};

/** What `env | grep -E '^(A|B)=.' | LC_ALL=C sort | sha256sum` prints in a service with these variables. */
export function inputsOf(env, names) {
  const lines = names
    // grep reads lines: of a value with a line break only the first one starts with the name.
    .map((name) => [name, env[name]?.split('\n', 1)[0]])
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}=${value}`)
    .sort((a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b)));
  const hash = createHash('sha256').update(lines.map((line) => `${line}\n`).join(''));
  return `${hash.digest('hex')}  -\n`;
}

const quoted = (value) => `'${value.replaceAll("'", "'\\''")}'`;

/** The content of an `env` file. `null` unsets a variable the service must not see. */
export function envFile(values) {
  return Object.entries(values)
    .filter(([, value]) => value !== undefined)
    .map(([name, value]) => (value === null ? `unset ${name}\n` : `export ${name}=${quoted(value)}\n`))
    .join('');
}

export const RABBITMQ_USER = 'attraccess';
/** The administrators every release creates unless the variables name others. */
export const DEFAULT_GRAFANA_USER = 'admin';
export const DEFAULT_PROXY_EMAIL = 'admin@attraccess.org';
export const grafanaUser = (env) => read(env, 'GF_SECURITY_ADMIN_USER') ?? DEFAULT_GRAFANA_USER;
export const proxyEmail = (env) => read(env, 'INITIAL_ADMIN_EMAIL') ?? DEFAULT_PROXY_EMAIL;

/** The variables every service starts with. */
export function serviceEnvironments(env, { passwords, databaseUrl, domain, leftover }) {
  return {
    attraccess: {
      DATABASE_URL: databaseUrl,
      MATTER_SIDECAR_AUTH_TOKEN: passwords.matterSidecar,
      ATTRACCESS_LEFTOVER_VARIABLES: leftover.length > 0 ? leftover.join(',') : undefined,
    },
    backup: { DATABASE_URL: databaseUrl },
    grafana: {
      GF_SECURITY_ADMIN_USER: grafanaUser(env),
      GF_SECURITY_ADMIN_PASSWORD: passwords.grafana,
      GF_SERVER_ROOT_URL: read(env, 'GF_SERVER_ROOT_URL') ?? (domain ? `https://grafana.${domain}/` : undefined),
    },
    // Nginx Proxy Manager writes this password to its log, so it never gets it: the setup creates the user instead.
    proxy: { INITIAL_ADMIN_EMAIL: null, INITIAL_ADMIN_PASSWORD: null },
    rabbitmq: { RABBITMQ_DEFAULT_USER: RABBITMQ_USER, RABBITMQ_DEFAULT_PASS: passwords.rabbitmq },
    zigbee2mqtt: {},
    'matter-sidecar': { MATTER_SIDECAR_AUTH_TOKEN: passwords.matterSidecar },
    'config-ui': {
      CONFIG_UI_PASSWORD: passwords.configUi,
      ATTRACCESS_BASE_DOMAIN: domain ?? '',
      DNS_LOCAL_DOMAIN: read(env, 'DNS_LOCAL_DOMAIN') ?? domain ?? '',
      HETZNER_RECORD_NAME: read(env, 'HETZNER_RECORD_NAME') ?? domain ?? '',
      PROXY_ADMIN_EMAIL: proxyEmail(env),
      PROXY_ADMIN_PASSWORD: passwords.proxy,
      TOOLS_PASSWORD: passwords.tools,
    },
  };
}

/** What `attraccess-passwords` in the config-ui terminal prints. */
export function loginsOf(env, { passwords, sources, domain }) {
  const login = (name, host, user, key) => ({
    name,
    url: domain ? `https://${host}.${domain}` : null,
    user,
    password: passwords[key],
    source: sources[key],
    ...(sources[key] === 'variable' && { variable: PASSWORD_VARIABLES[key] }),
  });
  return [
    login('Grafana', 'grafana', grafanaUser(env), 'grafana'),
    login('Nginx Proxy Manager', 'proxy', proxyEmail(env), 'proxy'),
    login('RabbitMQ', 'rabbitmq', RABBITMQ_USER, 'rabbitmq'),
    login('Config UI', 'config', read(env, 'CONFIG_UI_USERNAME') ?? 'admin', 'configUi'),
    { ...login('Mailpit and Zigbee2MQTT', 'mail', 'admin', 'tools'), note: 'Also for the zigbee address.' },
  ];
}
