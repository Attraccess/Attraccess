// Moves everything the database holds under one secret to another: the conversion of an existing installation to its
// main secret at startup, and the operator command that changes the main secret on purpose (main-secret.mjs).
//
// It does not list columns. It scans every text and JSON column of every table for encrypted tokens, so data of
// disabled or removed plugins and data inside JSON documents are found too. The caller owns the transaction: when
// anything cannot be read, this throws and the caller rolls back.
import { isDeepStrictEqual } from 'node:util';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { decryptToken, encryptToken, keyCheckOf, matchesKeyCheck } from './main-secret.mjs';

/**
 * The shortest token holds one byte: 12 (iv) + 1 + 16 (tag) bytes are 39 base64url characters. A match inside a longer
 * word is no token.
 */
const TOKEN = /(?<![A-Za-z0-9_.-])v1\.[A-Za-z0-9_-]{39,}(?![A-Za-z0-9_-])/g;
const TOKEN_SQL = 'v1\\.[A-Za-z0-9_-]{39,}';

/** The audit log refuses every update (trigger) and never holds credentials: its values are sanitised. */
const SKIPPED_TABLES = ['audit_log'];
const MAX_REPORTED = 20;
const BATCH_ROWS = 200;
const PLUGIN_STATE_FILE = '.npm-plugin-state.json';
/** The plugins of this repository, in case one was removed before the server recorded plugin names. */
const KNOWN_PLUGINS = ['matter', 'rabbitmq', 'reservations', 'shelly', 'status-wall', 'wago'];

const quote = (name) => `"${name.replaceAll('"', '""')}"`;
const errorPlace = ({ table, column, row }) => `${table}.${column} (${row})`;

export class UnreadableDataError extends Error {
  constructor(places, readable) {
    const listed = places.slice(0, MAX_REPORTED).map(errorPlace).join(', ');
    const more = places.length > MAX_REPORTED ? ` and ${places.length - MAX_REPORTED} more` : '';
    super(`${places.length} encrypted value(s) cannot be read: ${listed}${more}.`);
    this.name = 'UnreadableDataError';
    this.places = places;
    /** How many values the given secrets did open: 0 means the secret is simply the wrong one. */
    this.readable = readable;
  }
}

/** Every text-like column (text, varchar, JSON, and arrays of them) of the ordinary tables in the current schema. */
async function textColumns(client) {
  const { rows } = await client.query(
    `SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS "type"
       FROM pg_class c
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
       JOIN pg_type t ON t.oid = a.atttypid
       LEFT JOIN pg_type e ON e.oid = t.typelem AND t.typcategory = 'A'
      WHERE c.relnamespace = current_schema()::regnamespace AND c.relkind = 'r'
        AND has_table_privilege(c.oid, 'SELECT') AND has_table_privilege(c.oid, 'UPDATE')
        AND (t.typcategory = 'S' OR t.typname IN ('json', 'jsonb')
             OR e.typcategory = 'S' OR e.typname IN ('json', 'jsonb'))
      ORDER BY c.relname, a.attnum`,
  );
  const tables = new Map();
  for (const { table, column, type } of rows) {
    if (SKIPPED_TABLES.includes(table)) continue;
    tables.set(table, [...(tables.get(table) ?? []), { column, type }]);
  }
  return tables;
}

async function primaryKeys(client) {
  const { rows } = await client.query(
    `SELECT c.relname AS "table", a.attname AS "column"
       FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
       JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY (i.indkey)
      WHERE i.indisprimary AND c.relnamespace = current_schema()::regnamespace ORDER BY a.attnum`,
  );
  const keys = new Map();
  for (const { table, column } of rows) keys.set(table, [...(keys.get(table) ?? []), column]);
  // The number of a setting tells nobody which one it is.
  if (keys.has('setting')) keys.set('setting', [...keys.get('setting'), 'parent', 'key']);
  return keys;
}

/** Calls `visit(row)` for every row that holds something like a token. Values arrive as text. */
async function eachCandidateRow(client, table, columns, keyColumns, visit) {
  const values = columns.map(({ column }, index) => `${quote(column)}::text AS "v${index}"`);
  const key = keyColumns.length
    ? keyColumns.map((column) => `'${column.replaceAll("'", "''")} ' || ${quote(column)}::text`).join(` || ', ' || `)
    : `'row ' || ctid::text`;
  // LIKE first: it is several times faster than the expression, and hardly any row gets past it.
  const where = columns
    .map(({ column }) => `(${quote(column)}::text LIKE '%v1.%' AND ${quote(column)}::text ~ '${TOKEN_SQL}')`)
    .join(' OR ');
  await client.query(
    `DECLARE secret_scan NO SCROLL CURSOR FOR SELECT ctid::text AS "ctid", ${key} AS "row", ${values.join(', ')} ` +
      `FROM ${quote(table)} WHERE ${where}`,
  );
  try {
    for (;;) {
      const { rows } = await client.query(`FETCH ${BATCH_ROWS} FROM secret_scan`);
      for (const row of rows) await visit(row);
      if (rows.length < BATCH_ROWS) return;
    }
  } finally {
    // After a failed statement the transaction is aborted and closes the cursor itself.
    await client.query('CLOSE secret_scan').catch(() => undefined);
  }
}

/** A value of its own (whole column, JSON string, `encrypted:v1:` prefix), not a word inside someone's text. */
function standsAlone(text, start, end) {
  const before = text.slice(0, start);
  const after = text[end];
  const opened = start === 0 || /["{,]$/.test(before) || before.endsWith('encrypted:v1:');
  return opened && (after === undefined || /["\\},]/.test(after));
}

/** The row that says which main secret the data belongs to. It exists as soon as the data was converted to one. */
export const KEY_CHECK_SETTING = { parent: 'system', key: 'main_secret_check' };

/** The stored key check, or null for a database that has none (new, or written by an earlier version). */
export async function readKeyCheck(client) {
  if (!(await hasTable(client, 'setting'))) return null;
  const { rows } = await client.query('SELECT "value" FROM "setting" WHERE "parent" = $1 AND "key" = $2', [
    KEY_CHECK_SETTING.parent,
    KEY_CHECK_SETTING.key,
  ]);
  return rows[0]?.value ?? null;
}

/** Whether the data in this database was written with this main secret. */
export async function matchesKeyCheckOfDatabase(client, mainSecret) {
  const stored = await readKeyCheck(client);
  return stored !== null && matchesKeyCheck(mainSecret, stored);
}

/** Belongs in the transaction that converts the data. */
export async function writeKeyCheck(client, mainSecret) {
  await client.query(
    `INSERT INTO "setting" ("parent", "key", "value") VALUES ($1, $2, $3)
     ON CONFLICT ("parent", "key") DO UPDATE SET "value" = EXCLUDED."value", "updatedAt" = now()`,
    [KEY_CHECK_SETTING.parent, KEY_CHECK_SETTING.key, keyCheckOf(mainSecret)],
  );
}

/** Tries the keyrings and plugin ids; remembers the last match per table, because neighbours share a key. */
function tokenReader(keyrings, pluginIds, used = new Set()) {
  const pluginKeys = keyrings.map(() => new Map());
  const lastMatch = new Map();
  const attempt = (token, keyring, pluginId) => {
    let key = keyrings[keyring].content;
    if (pluginId !== null) {
      key = pluginKeys[keyring].get(pluginId) ?? keyrings[keyring].plugin(pluginId);
      pluginKeys[keyring].set(pluginId, key);
    }
    try {
      return { plaintext: decryptToken(key, token), pluginId };
    } catch {
      return null;
    }
  };
  return (token, table) => {
    const last = lastMatch.get(table);
    const known = last && attempt(token, last.keyring, last.pluginId);
    if (known) return known;
    for (let keyring = 0; keyring < keyrings.length; keyring++) {
      for (const pluginId of [null, ...pluginIds]) {
        const match = attempt(token, keyring, pluginId);
        if (!match) continue;
        lastMatch.set(table, { keyring, pluginId });
        used.add(keyring);
        return match;
      }
    }
    return null;
  };
}

/** With `closed`, values nobody can read are added there and stay as they are; without it they stop the scan. */
async function scan(client, tables, keys, read, replace, closed) {
  const counts = {};
  const unreadable = closed ?? [];
  let readable = 0;
  for (const [table, columns] of tables) {
    await eachCandidateRow(client, table, columns, keys.get(table) ?? [], async (row) => {
      const changes = [];
      columns.forEach(({ column, type }, index) => {
        const text = row[`v${index}`];
        if (text === null) return;
        const next = text.replace(TOKEN, (token, offset) => {
          const match = read(token, table);
          if (!match) {
            if (standsAlone(text, offset, offset + token.length)) unreadable.push({ table, column, row: row.row });
            return token;
          }
          readable++;
          counts[`${table}.${column}`] = (counts[`${table}.${column}`] ?? 0) + 1;
          return replace ? replace(match) : token;
        });
        if (next !== text) changes.push({ column, type, next });
      });
      if (changes.length === 0 || (!closed && unreadable.length > 0)) return;
      // One statement per row: an update moves the row, so its ctid is good for one update only.
      const assignments = changes.map(({ column, type }, index) => `${quote(column)} = $${index + 2}::text::${type}`);
      await client.query(`UPDATE ${quote(table)} SET ${assignments.join(', ')} WHERE ctid = $1::tid`, [
        row.ctid,
        ...changes.map(({ next }) => next),
      ]);
    });
  }
  if (!closed && unreadable.length > 0) throw new UnreadableDataError(unreadable, readable);
  return counts;
}

/** Whether the database holds any encrypted value. */
export async function hasEncryptedData(client) {
  for (const [table, columns] of await textColumns(client)) {
    let found = false;
    await inTransaction(client, () =>
      eachCandidateRow(client, table, columns, [], (row) => {
        found ||= columns.some((_, index) =>
          [...(row[`v${index}`] ?? '').matchAll(TOKEN)].some(({ 0: token, index: at }) =>
            standsAlone(row[`v${index}`], at, at + token.length),
          ),
        );
      }),
    );
    if (found) return true;
  }
  return false;
}

export async function inTransaction(client, work) {
  await client.query('BEGIN');
  try {
    const result = await work();
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw error;
  }
}

/**
 * Reads every value with the given keyrings and changes nothing; throws UnreadableDataError when one stays closed.
 * Returns the indexes of the keyrings that opened something. Runs inside the caller's transaction. `skipEnded` leaves
 * out the tables a conversion empties ({@link endHashedCredentials}). With an array `closed`, it adds the places of
 * unreadable values there instead of throwing.
 */
export async function verifyReadable(client, { from, pluginIds = [], skipEnded = false, closed }) {
  const used = new Set();
  const tables = await textColumns(client);
  if (skipEnded) for (const table of EMPTIED_TABLES) tables.delete(table);
  await scan(client, tables, await primaryKeys(client), tokenReader(from, pluginIds, used), null, closed);
  return used;
}

/**
 * Re-encrypts every value from the `from` keyrings to `to`, inside the caller's transaction. A second scan then reads
 * everything back with the new keys. Returns how many values each column had. Throws UnreadableDataError when a value
 * stays closed; with an array `closed` it adds the place there, leaves the value alone and goes on.
 */
export async function reencryptDatabase(client, { from, to, pluginIds = [], closed }) {
  const tables = await textColumns(client);
  const keys = await primaryKeys(client);
  // Reads stay possible; a server of an older release that still runs cannot add values under the old secret.
  for (const table of tables.keys()) await client.query(`LOCK TABLE ${quote(table)} IN SHARE ROW EXCLUSIVE MODE`);
  const newPluginKeys = new Map();
  const newKey = (pluginId) => {
    if (pluginId === null) return to.content;
    if (!newPluginKeys.has(pluginId)) newPluginKeys.set(pluginId, to.plugin(pluginId));
    return newPluginKeys.get(pluginId);
  };
  const replace = ({ plaintext, pluginId }) => encryptToken(newKey(pluginId), plaintext);
  const written = await scan(client, tables, keys, tokenReader(from, pluginIds), replace, closed);
  const verified = await scan(client, tables, keys, tokenReader([to], pluginIds), null, closed && []);
  // Column by column: an update can move a row, so the second scan may meet the columns in another order.
  if (!isDeepStrictEqual(verified, written)) {
    throw new Error('The check of the re-encrypted values failed.');
  }
  return written;
}

const EMPTIED_TABLES = ['session', 'mcp_oauth_token', 'two_factor_recovery_code'];

/**
 * Ends everything that is stored only as a keyed hash: such values cannot be converted, and a leftover would look
 * valid while it no longer works. Users sign in again and create new API tokens and recovery codes.
 */
export async function endHashedCredentials(client) {
  const statements = [
    ...EMPTIED_TABLES.map((table) => [table, `DELETE FROM "${table}"`]),
    ['api_token', 'UPDATE "api_token" SET "revokedAt" = now() WHERE "revokedAt" IS NULL'],
    ['mcp_oauth_grant', 'UPDATE "mcp_oauth_grant" SET "revokedAt" = now() WHERE "revokedAt" IS NULL'],
    ['two_factor_admin_code', 'DELETE FROM "two_factor_admin_code" WHERE "consumedAt" IS NULL'],
  ];
  for (const [table, sql] of statements) if (await hasTable(client, table)) await client.query(sql);
  for (const column of ['passwordResetToken', 'emailVerificationToken', 'deleteAccountToken']) {
    const { rows } = await client.query(
      `SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema() AND table_name = 'user' AND column_name = $1`,
      [column],
    );
    if (rows.length === 0) continue;
    await client.query(
      `UPDATE "user" SET "${column}" = NULL, "${column}ExpiresAt" = NULL WHERE "${column}" IS NOT NULL`,
    );
  }
}

export async function hasTable(client, table) {
  const { rows } = await client.query(
    `SELECT 1 FROM information_schema.tables WHERE table_schema = current_schema() AND table_name = $1`,
    [table],
  );
  return rows.length > 0;
}

// --- Plugin ids -------------------------------------------------------------------------------------------------------

/** As in apps/api/src/plugin-system/runtime/plugin-identity.ts: change both together. */
const pluginIdOf = (name) => createHash('sha256').update(name).digest('base64url').slice(0, 21);
const npmFolderOf = (packageName) => `npm-${Buffer.from(packageName).toString('base64url')}`;

function readJson(path) {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return undefined;
  }
}

function installedPluginNames(pluginDirectory) {
  const names = [];
  if (!pluginDirectory || !existsSync(pluginDirectory)) return names;
  for (const entry of readdirSync(pluginDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue;
    names.push(
      entry.name,
      `duplicate:${entry.name}`,
      readJson(join(pluginDirectory, entry.name, 'plugin.json'))?.name,
      readJson(join(pluginDirectory, entry.name, 'package.json'))?.name,
    );
  }
  const state = readJson(join(pluginDirectory, PLUGIN_STATE_FILE));
  for (const record of Array.isArray(state) ? state : []) names.push(record?.name, record?.installPath);
  return names;
}

/**
 * Every id a plugin of this installation has or had: each id has an encryption key of its own. An id that is not
 * needed costs nothing, a missing one would leave data unreadable.
 */
export async function collectPluginIds(client, pluginDirectory) {
  const ids = new Set();
  const names = new Set([
    ...KNOWN_PLUGINS,
    ...KNOWN_PLUGINS.map((name) => `@attraccess/plugin-${name}`),
    ...installedPluginNames(pluginDirectory),
  ]);
  const { rows: columns } = await client.query(
    `SELECT table_name AS "table", column_name AS "column" FROM information_schema.columns
      WHERE table_schema = current_schema() AND data_type IN ('text', 'character varying')
        AND (column_name IN ('pluginName', 'pluginId') OR (column_name = 'plugin' AND table_name LIKE 'reader_ui_%'))`,
  );
  for (const { table, column } of columns) {
    const { rows } = await client.query(
      `SELECT DISTINCT ${quote(column)} AS "value" FROM ${quote(table)} WHERE ${quote(column)} IS NOT NULL`,
    );
    for (const { value } of rows) {
      ids.add(value);
      names.add(value);
    }
  }
  if (await hasTable(client, 'plugin_data_record')) {
    const { rows } = await client.query(
      `SELECT DISTINCT jsonb_array_elements_text("legacyPluginIds") AS "id" FROM "plugin_data_record"
        WHERE jsonb_typeof("legacyPluginIds") = 'array'`,
    );
    for (const { id } of rows) ids.add(id);
  }
  for (const name of names) {
    if (typeof name !== 'string' || !name) continue;
    ids.add(pluginIdOf(name));
    ids.add(pluginIdOf(npmFolderOf(name)));
  }
  return [...ids].filter((id) => /^[A-Za-z0-9_-]{1,64}$/.test(id));
}
