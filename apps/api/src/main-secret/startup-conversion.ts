import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Logger } from '@nestjs/common';
import type { Client } from 'pg';
import {
  collectPluginIds,
  endHashedCredentials,
  hasEncryptedData,
  hasTable,
  inTransaction,
  readKeyCheck,
  reencryptDatabase,
  UnreadableDataError,
  type ValuePlace,
  verifyReadable,
  writeKeyCheck,
} from '../../scripts/lib/convert-secrets.mjs';
import {
  ensureMainSecret,
  type Keyring,
  keyringOf,
  mainKeyring,
  mainSecretDirectory,
  matchesKeyCheck,
  type PreviousSecret,
  readMainSecret,
  readPreviousSecrets,
  rememberPreviousSecret,
  writeSecretFile,
} from '../../scripts/lib/main-secret.mjs';
import { originOfUrl } from '../common/security/trusted-origins';
import { APP_KEYS, APP_PARENT } from '../settings/constants';
import { SERVER_KEYS, SERVER_PARENT, type ServerSettings, storedServerSetting } from '../settings/server-settings';
import { resolvePluginDir } from '../config/app.config';
import {
  isSet,
  type MovedSettings,
  movedValues,
  type MovedValues,
  originsToKeep,
  readMovedSettings,
  UPDATE_DOCS_URL,
} from './moved-variables';

const logger = new Logger('MainSecret');

/** An earlier SQLite installation that still has to be imported, and what the known secrets open of its data. */
export interface PendingSqlite {
  state: 'none' | 'plain' | 'readable' | 'unreadable';
  /** The places (`table.column`) of the values that stay closed. */
  closed: string[];
}
type InspectPendingSqlite = (keyrings: Keyring[]) => Promise<PendingSqlite>;

/** The values of the moved variables at the conversion, so a restored older backup is converted with them again. */
const PREVIOUS_SETTINGS_FILE = 'previous-settings.json';

/** A start that must not go on. Nothing was changed; the message says what the operator has to do. */
export class MainSecretError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(`${message}\nMore: ${UPDATE_DOCS_URL}`, options);
    this.name = 'MainSecretError';
  }
}

const ASK_FOR_SESSION_SECRET =
  'This database was written by an earlier version and holds data encrypted with AUTH_SESSION_SECRET, which is not ' +
  'set. Set AUTH_SESSION_SECRET to the value this installation used and start again: it is needed one last time, to ' +
  'move the data to the new main secret. Nothing was changed.';

const wrongSessionSecret = (detail: string) =>
  'AUTH_SESSION_SECRET is not the secret this database was written with, or a stored value is damaged. Set it to the ' +
  `value this installation used before and start again. Nothing was changed. ${detail}`;

const partlyUnreadable = (detail: string) =>
  `AUTH_SESSION_SECRET opens the stored data, but not all of it. ${detail} These values are damaged, or were written ` +
  'with an earlier value of AUTH_SESSION_SECRET. Start the earlier version again and enter these credentials once ' +
  'more or delete them there, or make the earlier secret known to this version (see the page below). Nothing was ' +
  'changed.';

const missingMainSecret = (directory: string) =>
  `The main secret of this installation is missing: there is no file "main-secret" in ${directory}, but the database ` +
  'was written with one. Restore this folder from your backup (it is part of the storage volume), or restore the ' +
  'database and the storage of the same backup. No new secret was created and nothing was changed.';

const mismatchedMainSecret = (directory: string) =>
  `The main secret in ${directory} does not belong to this database. Restore the storage and the database of the same ` +
  'backup. Nothing was changed.';

/** What the start knows before the migrations ran. `finish` runs after them, under the same lock. */
export interface PreparedSecret {
  /** Returns a sentence that names stored values no known secret opens, when a late check found any. */
  finish(): Promise<string | undefined>;
}

/**
 * Before the migrations: finds out which secret the data belongs to and stops when it is missing or wrong. After them
 * (`finish`): moves an installation of an earlier version to its main secret, once. The key check in the database is
 * written in the same transaction as the converted data, so it also says that this has been done.
 *
 * The caller holds the migration lock, so instances that start together take turns.
 */
export async function prepareMainSecret(
  client: Client,
  inspectPendingSqlite: InspectPendingSqlite,
  env: NodeJS.ProcessEnv = process.env,
): Promise<PreparedSecret> {
  const directory = mainSecretDirectory(env);
  const stored = readMainSecret(directory);
  const keyCheck = await readKeyCheck(client);
  const previous = readPreviousSecrets(directory);
  if (keyCheck !== null) {
    if (!stored) throw new MainSecretError(missingMainSecret(directory));
    if (matchesKeyCheck(stored, keyCheck)) {
      return {
        finish: async () => {
          const closed = await moveLateValues(client, env, stored);
          await storeBaseDomain(client, env, false);
          return closed;
        },
      };
    }
    const older = previous.find(({ kind, secret }) => kind === 'main' && matchesKeyCheck(secret, keyCheck));
    if (!older) throw new MainSecretError(mismatchedMainSecret(directory));
    // The secret was changed on purpose, and this is the state from before (a restored backup, or an interrupted change).
    return {
      finish: async () => {
        await moveToStoredSecret(client, env, stored, older);
        return undefined;
      },
    };
  }
  return prepareConversion(client, inspectPendingSqlite, env, directory, stored, previous);
}

async function prepareConversion(
  client: Client,
  inspectPendingSqlite: InspectPendingSqlite,
  env: NodeJS.ProcessEnv,
  directory: string,
  stored: string | null,
  previous: PreviousSecret[],
): Promise<PreparedSecret> {
  const current: PreviousSecret[] = isSet(env.AUTH_SESSION_SECRET)
    ? [{ kind: 'session-secret', secret: env.AUTH_SESSION_SECRET.trim() }]
    : [];
  const sources = [...current, ...previous, ...(stored ? [{ kind: 'main', secret: stored } as const] : [])];
  const keyrings = sources.map(keyringOf);

  const sqlite = await inspectPendingSqlite(keyrings);
  const encrypted = await hasEncryptedData(client);
  const sessionSecrets = sources.filter(({ kind }) => kind === 'session-secret');
  if (sessionSecrets.length === 0 && (sqlite.state !== 'none' || encrypted)) {
    throw new MainSecretError(ASK_FOR_SESSION_SECRET);
  }
  if (sqlite.state === 'unreadable') {
    throw new MainSecretError(wrongSessionSecret('It opens no value of the SQLite file.'));
  }
  if (sqlite.closed.length > 0) {
    throw new MainSecretError(partlyUnreadable(`In the SQLite file: ${sqlite.closed.join(', ')}.`));
  }
  let usable = sessionSecrets[0];
  if (encrypted) {
    logger.log('Checking the stored data before it moves to the main secret. This can take several minutes.');
    const opened = await explainUnreadable(() => rehearse(client, env, keyrings));
    // A backup from before the conversion may need the remembered secret although another value is set.
    usable = sources.find((source, index) => source.kind === 'session-secret' && opened.has(index)) ?? usable;
  }
  // Checked before anything changes: a value earlier versions refused still stops the start.
  readMovedSettings(await valuesToMove(client, env, directory, sqlite.state !== 'none'), () => undefined);

  // Released migrations encrypt with this variable; the conversion below reads what they write.
  const original = env.AUTH_SESSION_SECRET;
  if (usable) env.AUTH_SESSION_SECRET = usable.secret;
  return {
    finish: async () => {
      if (original === undefined) delete env.AUTH_SESSION_SECRET;
      else env.AUTH_SESSION_SECRET = original;
      await convert(client, env, directory, sources, usable);
      return undefined;
    },
  };
}

/** Reads everything the conversion will read, then takes the transaction back. Returns the keyrings that were needed. */
async function rehearse(client: Client, env: NodeJS.ProcessEnv, from: Keyring[]): Promise<Set<number>> {
  await client.query('BEGIN');
  try {
    await endHashedCredentials(client);
    return await verifyReadable(client, { from, pluginIds: await collectPluginIds(client, resolvePluginDir(env)) });
  } finally {
    await client.query('ROLLBACK').catch(() => undefined);
  }
}

async function explainUnreadable<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof UnreadableDataError) {
      const explain = error.readable > 0 ? partlyUnreadable : wrongSessionSecret;
      throw new MainSecretError(explain(error.message), { cause: error });
    }
    throw error;
  }
}

async function countUsers(client: Client): Promise<number> {
  if (!(await hasTable(client, 'user'))) return 0;
  const { rows } = await client.query('SELECT count(*)::int AS "count" FROM "user"');
  return rows[0].count;
}

/** The variables as set now; a restored older installation falls back to what its first conversion saw. */
async function valuesToMove(
  client: Client,
  env: NodeJS.ProcessEnv,
  directory: string,
  importPending = false,
): Promise<MovedValues> {
  const values = movedValues(env);
  if (!importPending && (await countUsers(client)) === 0) return values;
  return { ...readPreviousSettings(directory), ...values };
}

function readPreviousSettings(directory: string): MovedValues {
  const file = join(directory, PREVIOUS_SETTINGS_FILE);
  return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as MovedValues) : {};
}

async function convert(
  client: Client,
  env: NodeJS.ProcessEnv,
  directory: string,
  sources: PreviousSecret[],
  used: PreviousSecret | undefined,
): Promise<void> {
  const values = await valuesToMove(client, env, directory);
  const moved = readMovedSettings(values, (message) => logger.warn(message));
  const users = await countUsers(client);
  // On disk before the database refers to it. Without a commit below, the next start uses this same secret.
  const secret = ensureMainSecret(directory);
  const counts = await explainUnreadable(() =>
    inTransaction(client, async () => {
      // First: a sign-in that can never be used again must not stop the conversion.
      await endHashedCredentials(client);
      const written = await reencryptDatabase(client, {
        from: sources.map(keyringOf),
        to: mainKeyring(secret),
        pluginIds: await collectPluginIds(client, resolvePluginDir(env)),
      });
      await storeMovedSettings(client, moved, users > 0);
      await storeBaseDomain(client, env, users === 0);
      await writeKeyCheck(client, secret);
      if (users > 0 && Object.keys(values).length > 0) {
        writeSecretFile(directory, PREVIOUS_SETTINGS_FILE, `${JSON.stringify(values, null, 2)}\n`);
      }
      if (used) rememberPreviousSecret(directory, used);
      return written;
    }),
  );
  if (users === 0 && sum(counts) === 0) {
    logger.log(
      `This installation has its main secret in ${directory}. Back this folder up together with the database.`,
    );
    return;
  }
  logger.log(
    `Moved ${sum(counts)} encrypted values to the new main secret in ${directory} and checked them. Back this folder ` +
      'up together with the database: without it the stored credentials cannot be read.',
  );
  logger.warn(
    'Everyone has to sign in again. API tokens, connected MCP clients, two-factor recovery codes and open reset or ' +
      'verification links of the earlier version no longer work: create new ones.',
  );
}

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((total, count) => total + count, 0);

async function moveToStoredSecret(
  client: Client,
  env: NodeJS.ProcessEnv,
  secret: string,
  older: PreviousSecret,
): Promise<void> {
  const counts = await explainUnreadable(() =>
    inTransaction(client, async () => {
      await endHashedCredentials(client);
      const written = await reencryptDatabase(client, {
        from: [keyringOf(older)],
        to: mainKeyring(secret),
        pluginIds: await collectPluginIds(client, resolvePluginDir(env)),
      });
      await writeKeyCheck(client, secret);
      return written;
    }),
  );
  logger.log(`This database used the previous main secret: moved ${sum(counts)} encrypted values to the current one.`);
}

/**
 * Values an earlier version wrote after the conversion: it still ran beside the first start, or was started again
 * without a restore. They can only be found while AUTH_SESSION_SECRET is still set, so this is the time to move them.
 */
async function moveLateValues(client: Client, env: NodeJS.ProcessEnv, secret: string): Promise<string | undefined> {
  if (!isSet(env.AUTH_SESSION_SECRET)) return undefined;
  const from = [mainKeyring(secret), keyringOf({ kind: 'session-secret', secret: env.AUTH_SESSION_SECRET.trim() })];
  const pluginIds = await collectPluginIds(client, resolvePluginDir(env));
  let closed: ValuePlace[] = [];
  const used = await inTransaction(client, () => verifyReadable(client, { from, pluginIds, skipEnded: true, closed }));
  if (used.has(1)) {
    closed = [];
    await inTransaction(client, async () => {
      // What the earlier version signed or hashed is as useless as at the conversion, and could hold values of its own.
      await endHashedCredentials(client);
      await reencryptDatabase(client, { from, to: mainKeyring(secret), pluginIds, closed });
    });
    logger.warn(
      'An earlier version wrote to this database after the conversion. Its values were moved to the main secret too. ' +
        'Everyone has to sign in and create API tokens again. Do not start the earlier version on this database any more.',
    );
  }
  return closed.length > 0 ? new UnreadableDataError(closed, 0).message : undefined;
}

async function settingValue(client: Client, parent: string, key: string): Promise<string | null> {
  const { rows } = await client.query('SELECT "value" FROM "setting" WHERE "parent" = $1 AND "key" = $2', [
    parent,
    key,
  ]);
  return rows[0]?.value ?? null;
}

async function storeSetting(client: Client, parent: string, key: string, value: string | null): Promise<void> {
  if (value === null) return;
  await client.query(
    `INSERT INTO "setting" ("parent", "key", "value") VALUES ($1, $2, $3)
     ON CONFLICT ("parent", "key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()`,
    [parent, key, value],
  );
}

/** Copies the moved variables. The addresses in Settings win; another origin the variables named stays approved. */
async function storeMovedSettings(client: Client, moved: MovedSettings, existing: boolean): Promise<void> {
  const url = await settingValue(client, APP_PARENT, APP_KEYS.url);
  const publicInternetUrl = await settingValue(client, APP_PARENT, APP_KEYS.publicInternetUrl);
  if (!url) await storeSetting(client, APP_PARENT, APP_KEYS.url, moved.url);
  if (!publicInternetUrl) {
    await storeSetting(client, APP_PARENT, APP_KEYS.publicInternetUrl, moved.publicInternetUrl);
  }
  const kept = originsToKeep(moved, {
    url: url ?? moved.url,
    publicInternetUrl: publicInternetUrl ?? moved.publicInternetUrl,
  });
  const server: Partial<ServerSettings> = {
    ...moved.server,
    trustedOrigins: [...new Set([...(moved.server.trustedOrigins ?? []), ...kept])],
  };
  if (existing) {
    // Earlier versions connected unless told otherwise. Only a new installation is asked in its setup.
    server.licenseServerEnabled ??= true;
    server.telemetryEnabled ??= true;
  }
  for (const [name, value] of Object.entries(server) as [
    keyof ServerSettings,
    ServerSettings[keyof ServerSettings],
  ][]) {
    if (value !== undefined) await storeSetting(client, SERVER_PARENT, SERVER_KEYS[name], storedServerSetting(value));
  }
}

/**
 * ATTRACCESS_BASE_DOMAIN names a device that serves Attraccess under this name through its own reverse proxy (the balena
 * stack). It becomes the address in Settings while there is none; a new installation also trusts that one proxy.
 */
async function storeBaseDomain(client: Client, env: NodeJS.ProcessEnv, fresh: boolean): Promise<void> {
  if (!isSet(env.ATTRACCESS_BASE_DOMAIN)) return;
  const origin = originOfUrl(`https://${env.ATTRACCESS_BASE_DOMAIN.trim().toLowerCase()}`);
  if (!origin) {
    logger.warn('ATTRACCESS_BASE_DOMAIN is not a host name and was not stored as the address.');
    return;
  }
  if (!(await settingValue(client, APP_PARENT, APP_KEYS.url))) {
    await storeSetting(client, APP_PARENT, APP_KEYS.url, origin);
  }
  if (fresh && (await settingValue(client, SERVER_PARENT, SERVER_KEYS.trustProxy)) === null) {
    await storeSetting(client, SERVER_PARENT, SERVER_KEYS.trustProxy, '1');
  }
}

/** A process that does not migrate never converts: it waits for nothing and only checks that the secret fits. */
export async function checkMainSecret(client: Client, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const directory = mainSecretDirectory(env);
  const keyCheck = await readKeyCheck(client);
  if (keyCheck === null) {
    throw new MainSecretError(
      'This database has no main secret yet. SKIP_DATABASE_MIGRATIONS is set, so this instance does not create one: ' +
        'start the instance that runs the migrations first.',
    );
  }
  const stored = readMainSecret(directory);
  if (!stored) throw new MainSecretError(missingMainSecret(directory));
  if (!matchesKeyCheck(stored, keyCheck)) throw new MainSecretError(mismatchedMainSecret(directory));
}
