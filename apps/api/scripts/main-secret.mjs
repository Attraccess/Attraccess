#!/usr/bin/env node
/* eslint-disable no-console -- CLI output. */
// Shows or changes the main secret of this installation: the one secret every stored credential is encrypted with.
//
// Usage: node main-secret.mjs show
//        node main-secret.mjs change [--dry-run]
//   Docker image:    node /app/dist/apps/api/scripts/main-secret.mjs show
//   Source checkout: node apps/api/scripts/main-secret.mjs show (not through Nx, which stores the output of a target)
// `change` needs every API instance stopped and a database backup. It re-encrypts all data in one transaction, like the
// conversion at startup. If it is interrupted, the next start of the API finishes it. On a balena device (with
// SERVICE_SECRETS_DIR) it runs while the server runs: the next start of all services moves the data.
//
// Plain Node only: the production image ships this folder without TypeScript sources.
import { existsSync, readdirSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectPluginIds,
  endHashedCredentials,
  inTransaction,
  matchesKeyCheckOfDatabase,
  reencryptDatabase,
  verifyReadable,
  writeKeyCheck,
} from './lib/convert-secrets.mjs';
import { describeLocation, loadEnvironmentFile, resolveDatabaseProvider } from './lib/database-provider.mjs';
import {
  createMainSecret,
  mainKeyring,
  mainSecretDirectory,
  readMainSecret,
  readPreviousSecrets,
  rememberPreviousSecret,
  replaceMainSecret,
} from './lib/main-secret.mjs';

/** POSTGRES_MIGRATION_LOCK_KEY of the API: no instance starts while the data moves. */
const MIGRATION_LOCK_KEY = 584_585;

/** A stop the operator can act on: nothing was changed. */
export class MainSecretRefusedError extends Error {}

function storedSecret(directory) {
  const secret = readMainSecret(directory);
  if (secret) return secret;
  throw new MainSecretRefusedError(
    `There is no main secret in ${directory}. Run this where the API runs, with its STORAGE_ROOT.`,
  );
}

async function assertNoServerRuns(db) {
  const { rows } = await db.query('SELECT pg_try_advisory_lock($1) AS "locked"', [MIGRATION_LOCK_KEY]);
  const { rows: sessions } = await db.query(
    `SELECT count(*)::int AS "count" FROM pg_stat_activity
      WHERE datname = current_database() AND application_name = 'attraccess'`,
  );
  if (!rows[0].locked || sessions[0].count > 0) {
    throw new MainSecretRefusedError('Attraccess is running on this database. Stop every instance first.');
  }
}

/** Re-encrypts all data from the stored main secret to a new one. Returns how many values that were. */
export async function changeMainSecret(
  db,
  { directory, pluginDirectory, dryRun = false, secret = createMainSecret() },
) {
  const current = storedSecret(directory);
  // A check only reads, so it may run beside the server.
  if (!dryRun) await assertNoServerRuns(db);
  if (!(await matchesKeyCheckOfDatabase(db, current))) {
    for (const { kind, secret: earlier } of readPreviousSecrets(directory)) {
      if (kind !== 'main' || !(await matchesKeyCheckOfDatabase(db, earlier))) continue;
      throw new MainSecretRefusedError(
        'An earlier change of the main secret is not finished. Start Attraccess once to finish it; run this again ' +
          'afterwards only if you want another new secret.',
      );
    }
    throw new MainSecretRefusedError(`The main secret in ${directory} does not belong to this database.`);
  }
  const from = [mainKeyring(current)];
  const pluginIds = await collectPluginIds(db, pluginDirectory);
  if (dryRun) {
    await db.query('BEGIN');
    try {
      // Not endHashedCredentials: its row locks would hold up the server that still runs.
      await verifyReadable(db, { from, pluginIds, skipEnded: true });
    } finally {
      await db.query('ROLLBACK').catch(() => undefined);
    }
    return null;
  }
  // The files first: whatever happens from here on, one of the two secrets on disk opens the database, and the API
  // moves a database that still has the previous one when it starts.
  rememberPreviousSecret(directory, { kind: 'main', secret: current });
  replaceMainSecret(directory, secret);
  try {
    const counts = await inTransaction(db, async () => {
      await endHashedCredentials(db);
      const written = await reencryptDatabase(db, { from, to: mainKeyring(secret), pluginIds });
      await writeKeyCheck(db, secret);
      return written;
    });
    return Object.values(counts).reduce((total, count) => total + count, 0);
  } catch (error) {
    // A lost connection can hide a commit: only a database that still answers with the old secret gets it back.
    if (await matchesKeyCheckOfDatabase(db, current).catch(() => false)) replaceMainSecret(directory, current);
    throw error;
  }
}

/**
 * A balena device: only the files change now. The next start moves the data, and the setup service gives every service
 * its new password; without their `inputs` files the services wait for it (docker/setup/README.md).
 */
export async function changeAtNextStart(db, { directory, services, secret = createMainSecret() }) {
  const current = storedSecret(directory);
  if (!(await matchesKeyCheckOfDatabase(db, current))) {
    throw new MainSecretRefusedError(
      `The main secret in ${directory} does not belong to this database. After a change, restart all services first.`,
    );
  }
  rememberPreviousSecret(directory, { kind: 'main', secret: current });
  for (const service of readdirSync(services)) rmSync(join(services, service, 'inputs'), { force: true });
  replaceMainSecret(directory, secret);
}

export function parseArgs(argv) {
  const [command, ...options] = argv.filter((arg) => arg !== '--');
  if (command !== 'show' && command !== 'change') throw new Error('Usage: main-secret.mjs show | change [--dry-run]');
  const unknown = options.find((option) => command !== 'change' || option !== '--dry-run');
  if (unknown) throw new Error(`unknown argument: ${unknown}`);
  return { command, dryRun: options.includes('--dry-run') };
}

async function main() {
  loadEnvironmentFile();
  const { command, dryRun } = parseArgs(process.argv.slice(2));
  const directory = mainSecretDirectory();
  if (command === 'show') {
    if (process.env.NX_TASK_TARGET_TARGET === 'main-secret') {
      throw new MainSecretRefusedError(
        'Nx would keep a copy of the main secret in its cache. Run "node apps/api/scripts/main-secret.mjs show" instead.',
      );
    }
    console.log(storedSecret(directory));
    return;
  }
  const provider = resolveDatabaseProvider(process.env);
  const url = provider.defaultLocation(process.env);
  const { host, database } = describeLocation(url);
  const db = await provider.open(url);
  const services = process.env.SERVICE_SECRETS_DIR?.trim();
  try {
    if (!dryRun && services && existsSync(services)) {
      await changeAtNextStart(db, { directory, services });
      console.log(
        'The main secret was changed. Restart all services of the device now: the next start moves the data.',
      );
      console.log('Passwords of the tools on the device change too; "attraccess-passwords" in config-ui shows them.');
      return;
    }
    const count = await changeMainSecret(db, { directory, pluginDirectory: process.env.PLUGIN_DIR, dryRun });
    if (dryRun) {
      console.log(`Checked ${database} on ${host}: every stored value can be read. Nothing was changed.`);
      return;
    }
    console.log(
      `The main secret was changed: ${count} values in ${database} on ${host} were re-encrypted and checked.`,
    );
    console.log('Start Attraccess again and make a new backup of the database and the storage.');
    console.log(
      'Everyone has to sign in again. API tokens, connected MCP clients and two-factor recovery codes have to be created again.',
    );
  } finally {
    await provider.close(db);
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main().catch((error) => {
    console.error(`main-secret failed: ${error.message}`);
    process.exit(1);
  });
}
