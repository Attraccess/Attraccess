import { existsSync } from 'node:fs';
import type { DataSource } from 'typeorm';
import { decryptToken, type Keyring } from '../../../scripts/lib/main-secret.mjs';
import { resolveDatabasePath } from '../../config/storage-path';
import type { PendingSqlite } from '../../main-secret/startup-conversion';
import { createSqliteSource } from './sqlite-source';

const TOKEN = /^v1\.[A-Za-z0-9_-]{39,}$/;
/** Everyone signs in again after the conversion, so nothing in these tables has to be readable. */
const DISCARDED_TABLES = new Set(['session']);
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

const opens = (keyring: Keyring, token: string): boolean => {
  try {
    decryptToken(keyring.content, token);
    return true;
  } catch {
    return false;
  }
};

/**
 * Whether the given secrets open the encrypted values of a SQLite installation that still has to be imported. The
 * import rewrites that file, so a missing or wrong secret has to be found before. Only reads.
 */
export async function inspectPendingSqlite(keyrings: Keyring[], file = resolveDatabasePath()): Promise<PendingSqlite> {
  if (!existsSync(file)) return { state: 'none', closed: [] };
  const source = createSqliteSource(file, { readonly: true, fileMustExist: true } as object);
  await source.initialize();
  try {
    return await inspect(source, keyrings);
  } finally {
    await source.destroy();
  }
}

async function inspect(source: DataSource, keyrings: Keyring[]): Promise<PendingSqlite> {
  let state: PendingSqlite['state'] = 'plain';
  const closed: string[] = [];
  const tables: { name: string }[] = await source.query(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'audit_log'`,
  );
  for (const { name: table } of tables) {
    if (DISCARDED_TABLES.has(table)) continue;
    const columns: { name: string }[] = await source.query(`PRAGMA table_info(${quote(table)})`);
    for (const { name: column } of columns) {
      const rows: { value: unknown }[] = await source.query(
        `SELECT ${quote(column)} AS value FROM ${quote(table)} WHERE ${quote(column)} LIKE 'v1.%'`,
      );
      const tokens = rows.map(({ value }) => String(value)).filter((value) => TOKEN.test(value));
      if (tokens.length === 0) continue;
      // Core columns only: the import leaves plugin tables behind.
      const open = tokens.filter((token) => keyrings.some((keyring) => opens(keyring, token)));
      if (open.length > 0) state = 'readable';
      else if (state !== 'readable') state = 'unreadable';
      if (open.length < tokens.length) closed.push(`${table}.${column}`);
    }
  }
  return { state, closed };
}
