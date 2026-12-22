import type { Keyring } from './main-secret.mjs';

/** The part of a pg Client these functions use. */
export interface SqlClient {
  query(sql: string, params?: unknown[]): Promise<{ rows: Record<string, unknown>[] }>;
}
export class UnreadableDataError extends Error {
  readonly places: { table: string; column: string; row: string }[];
  readonly readable: number;
}
export function hasEncryptedData(client: SqlClient): Promise<boolean>;
export function inTransaction<T>(client: SqlClient, work: () => Promise<T>): Promise<T>;
export function reencryptDatabase(
  client: SqlClient,
  options: { from: Keyring[]; to: Keyring; pluginIds?: string[] },
): Promise<Record<string, number>>;
export function endHashedCredentials(client: SqlClient): Promise<void>;
export function hasTable(client: SqlClient, table: string): Promise<boolean>;
export function collectPluginIds(client: SqlClient, pluginDirectory?: string): Promise<string[]>;
export const KEY_CHECK_SETTING: { readonly parent: string; readonly key: string };
export function readKeyCheck(client: SqlClient): Promise<string | null>;
export function matchesKeyCheckOfDatabase(client: SqlClient, mainSecret: string): Promise<boolean>;
export function writeKeyCheck(client: SqlClient, mainSecret: string): Promise<void>;
export function verifyReadable(
  client: SqlClient,
  options: { from: Keyring[]; pluginIds?: string[] },
): Promise<Set<number>>;
