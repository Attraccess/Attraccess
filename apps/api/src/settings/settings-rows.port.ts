import type { TransactionScope } from '../database/unit-of-work';

/** The unit of work a setting is read through. */
export type SettingsReadContext = TransactionScope;

/** Persistence of the key/value settings rows and of the account counts the first-time setup status needs. */
export const SETTINGS_ROWS = Symbol.for('attraccess.settings.rows');

export interface SettingsRows {
  /** The stored value of one setting, or null when no row exists. With a context the read joins its transaction. */
  findValue(parent: string, key: string, context?: SettingsReadContext): Promise<string | null>;
  /** Creates the row or replaces its value (single statements, so the write lock is held briefly). */
  upsertValue(parent: string, key: string, value: string): Promise<void>;
  remove(parent: string, key: string): Promise<void>;
  /**
   * Runs `work` in one transaction that first takes the advisory lock named by `lock`, so the same work on every API
   * node runs one after another. `work` reads and writes through the rows it is given (the transaction's own
   * connection); everything commits together, or nothing when it throws. Absent on the standalone startup connection,
   * which never writes.
   */
  withLock?<T>(lock: SettingsLock, work: (rows: LockedSettingsRows) => Promise<T>): Promise<T>;
}

/** Settings writes that must not interleave across API nodes, each under an advisory lock of its own. */
export type SettingsLock = 'licenseKeys' | 'licenseModules';

/** The settings rows inside a {@link SettingsRows.withLock} transaction. Reads go past any cache. */
export interface LockedSettingsRows {
  findValue(parent: string, key: string): Promise<string | null>;
  upsertValue(parent: string, key: string, value: string): Promise<void>;
  remove(parent: string, key: string): Promise<void>;
}

export const SETUP_ACCOUNT_STATS = Symbol.for('attraccess.settings.setup-account-stats');

export interface SetupAccountStats {
  countAccounts(): Promise<number>;
  countVerifiedAccounts(): Promise<number>;
  /** Whether the installation has recorded that its first-time setup is done. Never cached. */
  isSetupCompleted(): Promise<boolean>;
}

/**
 * Settings rows on a short-lived connection of their own, for checks that run before the application connection
 * exists (the startup license evaluation). The caller closes it.
 */
export interface StandaloneSettingsRows extends SettingsRows {
  close(): Promise<void>;
}
