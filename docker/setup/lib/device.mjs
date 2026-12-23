// What is on the device: data of the services, the state of this setup, and the files it hands to the services.
import { chmodSync, chownSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { keyCheckOf, writeSecretFile } from '../../../apps/api/scripts/lib/main-secret.mjs';

/** In the storage of Attraccess and next to the PostgreSQL data: this device has had a main secret. */
const MARKER = '.attraccess-main-secret';
const STATE_FILE = 'state.json';
/** Owners of the folders whose service does not start as root. */
const OWNERS = { grafana: 472, 'matter-sidecar': 10001 };

const isFile = (path) => {
  try {
    return statSync(path).size > 0;
  } catch {
    return false;
  }
};

export function devicePaths(env) {
  const volumes = env.SETUP_VOLUMES_DIR || '/volumes';
  return {
    mainSecret: env.MAIN_SECRET_DIR || '/main-secret',
    services: env.SERVICE_SECRETS_DIR || '/service-secrets',
    postgres: join(volumes, 'postgres'),
    storage: join(volumes, 'attraccess'),
    grafanaDatabase: join(volumes, 'grafana', 'grafana.db'),
    proxyDatabase: join(volumes, 'proxy', 'database.sqlite'),
    zigbee: join(volumes, 'zigbee2mqtt'),
    dump: join(volumes, 'backup-state', 'before-update'),
  };
}

/** Judged by the files a server creates, never by "the volume is not empty". */
export function inspectDevice(paths) {
  const versions = existsSync(paths.postgres) ? readdirSync(paths.postgres) : [];
  return {
    postgres:
      isFile(join(paths.postgres, 'data', 'PG_VERSION')) ||
      versions.some((version) => isFile(join(paths.postgres, version, 'docker', 'PG_VERSION'))),
    sqlite: isFile(join(paths.storage, 'attraccess.sqlite')),
    grafana: isFile(paths.grafanaDatabase),
    proxy: isFile(paths.proxyDatabase),
    managed: [paths.storage, paths.postgres].some((folder) => isFile(join(folder, MARKER))),
  };
}

export function markManaged(paths, mainSecret) {
  for (const folder of [paths.postgres, paths.storage]) {
    if (existsSync(folder)) writeMarker(folder, keyCheckOf(mainSecret));
  }
}

function writeMarker(folder, content) {
  // Not the folder's own mode: PostgreSQL and Attraccess own these folders.
  const mode = statSync(folder).mode & 0o7777;
  writeSecretFile(folder, MARKER, `${content}\n`);
  chmodSync(folder, mode);
}

/**
 * Makes an update out of the next steps, for a device that went back to its earlier release: no service starts with the
 * values from before, and the dump of the first update makes room for a new one. The main secret stays.
 */
export function forgetUpdate(paths) {
  for (const service of existsSync(paths.services) ? readdirSync(paths.services) : []) {
    rmSync(join(paths.services, service, 'inputs'), { force: true });
  }
  rmSync(paths.dump, { recursive: true, force: true });
  for (const folder of [paths.postgres, paths.storage]) rmSync(join(folder, MARKER), { force: true });
  rmSync(join(paths.services, 'setup', STATE_FILE), { force: true });
}

export function readState(paths) {
  const file = join(paths.services, 'setup', STATE_FILE);
  return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
}

export function writeState(paths, state) {
  writeSecretFile(join(paths.services, 'setup'), STATE_FILE, `${JSON.stringify(state, null, 2)}\n`);
}

const folderOf = (paths, service) => {
  const folder = join(paths.services, service);
  if (!existsSync(folder)) mkdirSync(folder, { recursive: true, mode: 0o700 });
  if (process.getuid?.() === 0) chownSync(folder, OWNERS[service] ?? 0, OWNERS[service] ?? 0);
  return folder;
};

export function readServiceFile(paths, service, name) {
  try {
    return readFileSync(join(paths.services, service, name), 'utf8');
  } catch {
    return null;
  }
}

/** Files of a service, owner-only. */
export function writeServiceFile(paths, service, name, content) {
  writeSecretFile(folderOf(paths, service), name, content);
}

/** Lets a service start. The hash comes last: a service never sees it before its values are complete. */
export function releaseService(paths, service, environment, inputs) {
  if (readServiceFile(paths, service, 'env') !== environment) {
    rmSync(join(folderOf(paths, service), 'inputs'), { force: true });
    writeServiceFile(paths, service, 'env', environment);
  }
  if (readServiceFile(paths, service, 'inputs') !== inputs) writeServiceFile(paths, service, 'inputs', inputs);
}

/** True while the service still waits for the values of this start, so its files may be changed. */
export function isWaiting(paths, service, environment, inputs) {
  return readServiceFile(paths, service, 'inputs') !== inputs || readServiceFile(paths, service, 'env') !== environment;
}
