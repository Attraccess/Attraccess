import { DataSource, type DataSourceOptions, type EntityManager } from 'typeorm';
import type {
  PluginDataRecord,
  PluginDataStore,
  PluginOwnedRowCounts,
  RecordedStorageDrop,
} from '../../../plugin-system/persistence/plugin-data-store.port';
import {
  legacyMigrationsTableOf,
  PLUGIN_DATA_RECORD_TABLE,
  type PluginStorageProtectionRecord,
  versionsTableName,
} from '../../../plugin-system/plugin-storage/storage-model';
import { postgresStorageDialect } from './postgres-storage-dialect';
import { lockPluginStorage } from './postgres-storage-migration-driver';

const { quote } = postgresStorageDialect;
const RECORD = quote(PLUGIN_DATA_RECORD_TABLE);
/** Serialises the id moves of replicas that start together. */
const IDENTITY_LOCK = 'attraccess:plugin-identity';
/** How long a data delete waits for a table lock (the removed plugin's code may hold one) before it gives up. */
const DROP_LOCK_TIMEOUT = '5s';

interface RecordRow {
  pluginName: string;
  namespace: string | null;
  legacyNamespace: string | null;
  tables: unknown;
  storageRecorded: boolean;
  protection: unknown;
  legacyPluginIds: unknown;
}

const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

function protectionOf(value: unknown): PluginStorageProtectionRecord | null {
  const reason = (value as { reason?: { en?: unknown; de?: unknown } } | null)?.reason;
  return typeof reason?.en === 'string' && typeof reason.de === 'string'
    ? { reason: { en: reason.en, de: reason.de } }
    : null;
}

function toRecord(row: RecordRow): PluginDataRecord {
  return {
    pluginName: row.pluginName,
    namespace: row.namespace,
    legacyNamespace: row.legacyNamespace,
    tables: strings(row.tables),
    storageRecorded: row.storageRecorded === true,
    protection: protectionOf(row.protection),
    legacyPluginIds: strings(row.legacyPluginIds),
  };
}

/**
 * PostgreSQL side of the plugin data records. Like the plugin storage migration driver, every call opens a
 * short-lived connection of its own: the boot moves plugin ids before the application connection exists.
 */
export class PostgresPluginDataStore implements PluginDataStore {
  constructor(private readonly base: () => DataSourceOptions) {}

  private async withManager<T>(work: (manager: EntityManager) => Promise<T>): Promise<T> {
    const base = this.base() as DataSourceOptions & { extra?: Record<string, unknown> };
    const source = new DataSource({
      ...base,
      entities: [],
      synchronize: false,
      migrationsRun: false,
      migrations: [],
      poolSize: 1,
      extra: { ...base.extra, max: 1 },
    } as DataSourceOptions);
    await source.initialize();
    try {
      return await source.transaction(work);
    } finally {
      await source.destroy();
    }
  }

  async listRecords(): Promise<PluginDataRecord[]> {
    return this.withManager(async (manager) => {
      const rows: RecordRow[] = await manager.query(`SELECT * FROM ${RECORD} ORDER BY "pluginName"`);
      return rows.map(toRecord);
    });
  }

  async findRecord(pluginName: string): Promise<PluginDataRecord | null> {
    return this.withManager(async (manager) => {
      const rows: RecordRow[] = await manager.query(`SELECT * FROM ${RECORD} WHERE "pluginName" = $1`, [pluginName]);
      return rows[0] ? toRecord(rows[0]) : null;
    });
  }

  async recordLegacyIds(pluginName: string, ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.withManager(async (manager) => {
      const rows: RecordRow[] = await manager.query(`SELECT * FROM ${RECORD} WHERE "pluginName" = $1 FOR UPDATE`, [
        pluginName,
      ]);
      const recorded = rows[0] ? strings(rows[0].legacyPluginIds) : [];
      const merged = [...new Set([...recorded, ...ids])];
      if (rows[0] && merged.length === recorded.length) return;
      await manager.query(
        `INSERT INTO ${RECORD} ("pluginName", "legacyPluginIds", "updatedAt") VALUES ($1, $2::jsonb, now()) ` +
          `ON CONFLICT ("pluginName") DO UPDATE SET "legacyPluginIds" = EXCLUDED."legacyPluginIds", "updatedAt" = now()`,
        [pluginName, JSON.stringify(merged)],
      );
    });
  }

  async moveIdentity(fromIds: readonly string[], toId: string): Promise<PluginOwnedRowCounts> {
    const sources = [...new Set(fromIds)].filter((id) => id !== toId);
    if (sources.length === 0) return { readers: 0, bleEndpoints: 0 };
    return this.withManager(async (manager) => {
      await manager.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [IDENTITY_LOCK]);
      let readers = 0;
      let bleEndpoints = 0;
      // One source id at a time: its rows are unique among themselves, so only rows the target already has collide.
      for (const fromId of sources) {
        const movedReaders: unknown[] = await manager.query(
          `UPDATE "plugin_reader" AS moving SET "pluginId" = $2 WHERE moving."pluginId" = $1 AND NOT EXISTS ` +
            `(SELECT 1 FROM "plugin_reader" kept WHERE kept."pluginId" = $2 AND kept."deviceId" = moving."deviceId") ` +
            `RETURNING moving."id"`,
          [fromId, toId],
        );
        const movedEndpoints: unknown[] = await manager.query(
          `UPDATE "plugin_ble_endpoint" AS moving SET "pluginId" = $2 WHERE moving."pluginId" = $1 AND NOT EXISTS ` +
            `(SELECT 1 FROM "plugin_ble_endpoint" kept WHERE kept."pluginId" = $2 AND kept."readerId" = moving."readerId" ` +
            `AND kept."address" = moving."address") RETURNING moving."id"`,
          [fromId, toId],
        );
        readers += rowsOf(movedReaders);
        bleEndpoints += rowsOf(movedEndpoints);
      }
      return { readers, bleEndpoints };
    });
  }

  async countRowsByPluginId(): Promise<Map<string, PluginOwnedRowCounts>> {
    return this.withManager(async (manager) => {
      const rows: Array<{ pluginId: string; readers: string | number; bleEndpoints: string | number }> =
        await manager.query(
          `SELECT "pluginId", SUM("readers") AS "readers", SUM("bleEndpoints") AS "bleEndpoints" FROM (` +
            `SELECT "pluginId", COUNT(*) AS "readers", 0 AS "bleEndpoints" FROM "plugin_reader" GROUP BY "pluginId" ` +
            `UNION ALL ` +
            `SELECT "pluginId", 0 AS "readers", COUNT(*) AS "bleEndpoints" FROM "plugin_ble_endpoint" GROUP BY "pluginId"` +
            `) AS owned GROUP BY "pluginId"`,
        );
      return new Map(
        rows.map((row) => [row.pluginId, { readers: Number(row.readers), bleEndpoints: Number(row.bleEndpoints) }]),
      );
    });
  }

  async dropRecordedStorage(pluginName: string, isOwnTable: (table: string) => boolean): Promise<RecordedStorageDrop> {
    return this.withManager(async (manager) => {
      const nothing: RecordedStorageDrop = { dropped: [], skipped: [] };
      const recordOf = async (lock: string) => {
        const rows: RecordRow[] = await manager.query(`SELECT * FROM ${RECORD} WHERE "pluginName" = $1${lock}`, [
          pluginName,
        ]);
        return rows[0] ? toRecord(rows[0]) : null;
      };
      // The storage lock first, as a migration of this plugin takes it before it writes the record: a reinstall
      // migrating meanwhile waits for the drop (or the drop for it), never both for each other.
      const unlocked = await recordOf('');
      if (!unlocked?.storageRecorded || !unlocked.namespace) return nothing;
      await lockPluginStorage(manager, unlocked.namespace);
      const record = await recordOf(' FOR UPDATE');
      if (!record?.storageRecorded || record.namespace !== unlocked.namespace) return nothing;
      const owner = {
        pluginName,
        namespace: record.namespace,
        ...(record.legacyNamespace ? { legacyNamespace: record.legacyNamespace } : {}),
      };
      // The removed plugin's code runs until the restart: a DROP waiting behind one of its open transactions would
      // queue every later query on that table. Give up instead; the whole drop rolls back and is reported.
      await manager.query(`SET LOCAL lock_timeout = '${DROP_LOCK_TIMEOUT}'`);
      const dropped: string[] = [];
      const skipped: string[] = [];
      // Children first (recorded parents before children). Exactly the recorded names; no CASCADE.
      for (const table of [...record.tables].reverse()) {
        if (!isOwnTable(table)) {
          skipped.push(table);
          continue;
        }
        await manager.query(`DROP TABLE IF EXISTS ${quote(table)}`);
        dropped.push(table);
      }
      await manager.query(`DROP TABLE IF EXISTS ${quote(versionsTableName(owner.namespace))}`);
      await manager.query(`DROP TABLE IF EXISTS ${quote(legacyMigrationsTableOf(owner))}`);
      await manager.query(
        `UPDATE ${RECORD} SET "tables" = $2::jsonb, "storageRecorded" = false, "updatedAt" = now() ` +
          `WHERE "pluginName" = $1`,
        [pluginName, JSON.stringify(skipped.reverse())],
      );
      return { dropped, skipped };
    });
  }

  async deleteRecord(pluginName: string): Promise<void> {
    await this.withManager((manager) => manager.query(`DELETE FROM ${RECORD} WHERE "pluginName" = $1`, [pluginName]));
  }
}

/** TypeORM returns `[rows, count]` for an UPDATE ... RETURNING on PostgreSQL. */
function rowsOf(result: unknown[]): number {
  if (result.length === 2 && Array.isArray(result[0]) && typeof result[1] === 'number') return result[1];
  return result.length;
}
