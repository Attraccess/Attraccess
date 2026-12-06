import type { PluginStorageProtectionRecord } from '../plugin-storage/storage-model';

/**
 * The host's record of one plugin's data, kept in the host's own bookkeeping so the data of a plugin that is no
 * longer installed can be listed and deleted without its bundle. Written when the plugin's storage migrates (and so
 * backfilled at boot for every installed plugin with committed storage) and when the boot moves its old ids.
 */
export interface PluginDataRecord {
  readonly pluginName: string;
  /** The storage namespace; null when only ids are recorded. */
  readonly namespace: string | null;
  /** The 1.x namespace of an adopting plugin, which names its legacy migrations table. */
  readonly legacyNamespace: string | null;
  /** The physical tables the plugin's committed versions created, parents before children. */
  readonly tables: readonly string[];
  /** Whether the plugin's storage is recorded (it has or had committed versions and they were not dropped). */
  readonly storageRecorded: boolean;
  readonly protection: PluginStorageProtectionRecord | null;
  /** The ids the plugin had before its id followed its name (folder-derived). */
  readonly legacyPluginIds: readonly string[];
}

/** The rows the host keeps for one plugin id. */
export interface PluginOwnedRowCounts {
  readonly readers: number;
  readonly bleEndpoints: number;
}

/** What a recorded storage drop did. */
export interface RecordedStorageDrop {
  /** Tables that were dropped (or did not exist any more). */
  readonly dropped: readonly string[];
  /** Recorded tables that were left alone because another plugin's namespace claims them. */
  readonly skipped: readonly string[];
}

/**
 * Persistence of the plugin data records and the host rows keyed by plugin id. Every call runs on a short-lived
 * connection of its own, so it works at boot before the application connection opens.
 */
export interface PluginDataStore {
  listRecords(): Promise<PluginDataRecord[]>;
  findRecord(pluginName: string): Promise<PluginDataRecord | null>;
  /** Adds `ids` to the plugin's legacy ids, creating its record when it has none. */
  recordLegacyIds(pluginName: string, ids: readonly string[]): Promise<void>;
  /**
   * Moves the readers and BLE endpoints of `fromIds` to `toId`, in one transaction under a lock that serialises
   * replicas starting together. A row whose move would collide with a row the plugin already has under `toId` (same
   * device, or same reader and address) stays where it is. Idempotent. Returns how many rows moved.
   */
  moveIdentity(fromIds: readonly string[], toId: string): Promise<PluginOwnedRowCounts>;
  /** Reader and BLE endpoint counts per plugin id. */
  countRowsByPluginId(): Promise<Map<string, PluginOwnedRowCounts>>;
  /**
   * Drops exactly the recorded tables of the plugin (never by name prefix, never CASCADE), its version bookkeeping
   * and its legacy migrations table, and marks its storage as no longer recorded, in one transaction under the
   * plugin's migration lock. A recorded table for which `isOwnTable` is false is left in place and reported. A table
   * lock it cannot get within a few seconds (the removed plugin's code still uses the table) fails the whole drop.
   */
  dropRecordedStorage(pluginName: string, isOwnTable: (table: string) => boolean): Promise<RecordedStorageDrop>;
  /** Deletes the plugin's record (its data is gone). */
  deleteRecord(pluginName: string): Promise<void>;
}

/** Optional provider that replaces the backend's store (tests). */
export const PLUGIN_DATA_STORE = Symbol.for('attraccess.plugin-system.data-store');
