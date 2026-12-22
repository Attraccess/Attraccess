import { existsSync } from 'node:fs';
import type { DataSource } from 'typeorm';
import { decryptToken, type Keyring } from '../../scripts/lib/main-secret.mjs';
import { resolveDatabasePath } from '../config/storage-path';
import { createSqliteSource } from '../database/sqlite/sqlite-source';

const TOKEN = /^v1\.[A-Za-z0-9_-]{39,}$/;
const quote = (name: string) => `"${name.replaceAll('"', '""')}"`;

export type SqliteState = 'none' | 'plain' | 'readable' | 'unreadable';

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
export async function inspectPendingSqlite(keyrings: Keyring[], file = resolveDatabasePath()): Promise<SqliteState> {
  if (!existsSync(file)) return 'none';
  const source = createSqliteSource(file, { readonly: true, fileMustExist: true } as object);
  await source.initialize();
  try {
    return await inspect(source, keyrings);
  } finally {
    await source.destroy();
  }
}

async function inspect(source: DataSource, keyrings: Keyring[]): Promise<SqliteState> {
  let state: SqliteState = 'plain';
  const tables: { name: string }[] = await source.query(
    `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'audit_log'`,
  );
  for (const { name: table } of tables) {
    const columns: { name: string }[] = await source.query(`PRAGMA table_info(${quote(table)})`);
    for (const { name: column } of columns) {
      const rows: { value: unknown }[] = await source.query(
        `SELECT ${quote(column)} AS value FROM ${quote(table)} WHERE ${quote(column)} LIKE 'v1.%'`,
      );
      const tokens = rows.map(({ value }) => String(value)).filter((value) => TOKEN.test(value));
      if (tokens.length === 0) continue;
      // Core columns only: the import leaves plugin tables behind.
      if (tokens.some((token) => keyrings.some((keyring) => opens(keyring, token)))) state = 'readable';
      else if (state !== 'readable') state = 'unreadable';
    }
  }
  return state;
}
