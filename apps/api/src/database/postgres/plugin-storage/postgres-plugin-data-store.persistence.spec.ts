import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client } from 'pg';
import { definePluginStorage, f, step, table } from '@attraccess/plugins-backend-sdk';
import { createTestDatabaseLocation, type TestDatabaseLocation } from '../../../test-utils/test-database';
import { compilePluginStorage } from '../../../plugin-system/plugin-storage/storage-schema';
import { StorageMigrationRunner } from '../../../plugin-system/plugin-storage/storage-migration-runner';
import { PluginDataService } from '../../../plugin-system/plugin-data.service';
import { PluginMigrationService } from '../../../plugin-system/plugin-migration.service';
import { PluginService } from '../../../plugin-system/plugin.service';
import { pluginIdOf } from '../../../plugin-system/runtime/plugin-identity';
import { postgresStorageDdl } from './postgres-storage-ddl';
import { PostgresPluginDataStore } from './postgres-plugin-data-store';
import { PostgresStorageMigrationDriver, pluginStorageLockKey } from './postgres-storage-migration-driver';

jest.setTimeout(60_000);

const items = table({ id: f.id(), label: f.string() });
const notes = table({ id: f.id(), itemId: f.integer() });

/** A plugin `name` with two versions of storage; `protection` as the plugin declares it. */
function storageOf(name: string, protection?: { reason: { en: string; de: string } }) {
  return compilePluginStorage(
    name,
    definePluginStorage({
      tables: { items, notes },
      migrations: [
        { version: 1, name: 'items', steps: [step.createTable('items', items)] },
        { version: 2, name: 'notes', steps: [step.createTable('notes', notes)] },
      ],
      ...(protection ? { protection } : {}),
    }),
    { reservedTables: new Set() },
  );
}

describe('PostgresPluginDataStore', () => {
  let database: TestDatabaseLocation;
  let store: PostgresPluginDataStore;
  let runner: StorageMigrationRunner;

  beforeEach(async () => {
    database = await createTestDatabaseLocation();
    const options = () => ({ type: 'postgres' as const, url: database.location });
    store = new PostgresPluginDataStore(options);
    runner = new StorageMigrationRunner(new PostgresStorageMigrationDriver(options), postgresStorageDdl);
  });

  afterEach(() => database.remove());

  async function sql<T = Record<string, unknown>>(statement: string, values: unknown[] = []): Promise<T[]> {
    const client = new Client({ connectionString: database.location });
    await client.connect();
    try {
      return (await client.query(statement, values)).rows as T[];
    } finally {
      await client.end();
    }
  }
  /** Every table of the `demo` and `demo_extra` namespaces, their storage bookkeeping and 1.x migrations included. */
  const tables = async () =>
    (
      await sql<{ name: string }>(
        `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ` +
          `AND table_name ~ '^plugin_(storage_migrations_|migrations_)?demo' ORDER BY 1`,
      )
    ).map((row) => row.name);
  const DEMO = ['plugin_demo_items', 'plugin_demo_notes', 'plugin_storage_migrations_demo'];
  const DEMO_EXTRA = [
    'plugin_demo_extra_items',
    'plugin_demo_extra_notes',
    'plugin_migrations_demo_extra',
    'plugin_storage_migrations_demo_extra',
  ];
  /** A 1.x migrations table, as an adopted plugin keeps it next to its storage bookkeeping. */
  const legacyMigrations = (pluginName: string) =>
    sql(`CREATE TABLE "plugin_migrations_${pluginName.replace(/-/g, '_')}" ("id" integer)`);
  const readersOf = async (pluginId: string) =>
    (
      await sql<{ deviceId: string }>(`SELECT "deviceId" FROM "plugin_reader" WHERE "pluginId" = $1 ORDER BY 1`, [
        pluginId,
      ])
    ).map((row) => row.deviceId);
  const addReader = (pluginId: string, deviceId: string) =>
    sql(`INSERT INTO "plugin_reader" ("pluginId", "deviceId", "name", "capabilities") VALUES ($1, $2, $2, '{}')`, [
      pluginId,
      deviceId,
    ]);

  it('records the tables and the protection of a plugin as its storage migrates (the boot backfill)', async () => {
    const reason = { en: 'Devices leave the fabric.', de: 'Geräte verlassen die Fabric.' };
    await runner.migrate(storageOf('demo', { reason }));

    expect(await store.findRecord('demo')).toEqual({
      pluginName: 'demo',
      namespace: 'demo',
      legacyNamespace: null,
      tables: ['plugin_demo_items', 'plugin_demo_notes'],
      storageRecorded: true,
      protection: { reason },
      legacyPluginIds: [],
    });

    // A boot that migrates nothing writes the record again (backfill): a dropped protection is dropped here too.
    await runner.migrate(storageOf('demo'));
    expect((await store.findRecord('demo'))?.protection).toBeNull();
  });

  describe('deleting the data of a removed plugin (PluginDataService on this store)', () => {
    const readers = { deleteAllForPlugin: jest.fn().mockResolvedValue(undefined) };
    const ble = { deleteAllForPlugin: jest.fn().mockResolvedValue(undefined) };
    let pluginPath: string;
    const previousPluginPath = PluginService.PLUGIN_PATH;
    const deleteRemoved = async (pluginName: string) => {
      const service = new PluginDataService(readers as never, ble as never, store);
      return service.deleteData(await service.findRemoved(pluginIdOf(pluginName)));
    };

    beforeEach(() => {
      pluginPath = mkdtempSync(join(tmpdir(), 'plugin-data-store-'));
      PluginService.PLUGIN_PATH = pluginPath;
      // Both plugins are removed; only their records name their storage.
      jest.spyOn(PluginService, 'getDiscoveredPlugins').mockReturnValue([]);
      jest.spyOn(PluginMigrationService, 'hasCommittedStorage').mockResolvedValue(false);
    });

    afterEach(() => {
      jest.restoreAllMocks();
      PluginService.PLUGIN_PATH = previousPluginPath;
      rmSync(pluginPath, { recursive: true, force: true });
    });

    it('drops the tables and bookkeeping of its namespace, never those of a longer one that shares the prefix', async () => {
      await runner.migrate(storageOf('demo'));
      await runner.migrate(storageOf('demo-extra'));
      await legacyMigrations('demo');
      await legacyMigrations('demo-extra');
      // A record that names a table of the longer namespace (hand-edited, or written by a faulty release).
      await sql(
        `UPDATE "plugin_data_record" SET "tables" = '["plugin_demo_items","plugin_demo_notes","plugin_demo_extra_items"]' ` +
          `WHERE "pluginName" = 'demo'`,
      );

      const deletion = await deleteRemoved('demo');

      expect(deletion).toMatchObject({ pluginName: 'demo', tables: 2, complete: true });
      expect(await tables()).toEqual(DEMO_EXTRA);
      expect(await store.findRecord('demo')).toEqual(null);
      expect(await store.findRecord('demo-extra')).toMatchObject({
        storageRecorded: true,
        tables: ['plugin_demo_extra_items', 'plugin_demo_extra_notes'],
      });
    });

    it('starts over with empty tables when the plugin is installed again after the delete', async () => {
      await runner.migrate(storageOf('demo'));
      await sql(`INSERT INTO "plugin_demo_items" ("label") VALUES ('kept?')`);

      await deleteRemoved('demo');
      expect(await tables()).toEqual([]);
      await runner.migrate(storageOf('demo'));

      expect(await tables()).toEqual(DEMO);
      expect(await sql(`SELECT * FROM "plugin_demo_items"`)).toEqual([]);
      expect((await store.findRecord('demo'))?.storageRecorded).toBe(true);
    });
  });

  it('resumes with the rows when a plugin whose data was kept is installed again', async () => {
    await runner.migrate(storageOf('demo'));
    await sql(`INSERT INTO "plugin_demo_items" ("label") VALUES ('kept')`);

    // Removed without deleting its data: nothing touches the database. Installed again, it migrates once more.
    const plan = await runner.migrate(storageOf('demo'));

    expect(plan).toMatchObject({ pending: [] });
    expect(await sql<{ label: string }>(`SELECT "label" FROM "plugin_demo_items"`)).toEqual([{ label: 'kept' }]);
    expect(await tables()).toEqual(DEMO);
  });

  it('waits for a running migration of the plugin without locking its record first (no deadlock)', async () => {
    await runner.migrate(storageOf('demo'));
    const migration = new Client({ connectionString: database.location });
    await migration.connect();
    try {
      // A migration holds the storage lock and then writes the record (see the migration driver's recordData).
      await migration.query('BEGIN');
      await migration.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [pluginStorageLockKey('demo')]);
      const drop = store.dropRecordedStorage('demo', () => true);
      await new Promise((resolve) => setTimeout(resolve, 300));
      await migration.query(`SELECT * FROM "plugin_data_record" WHERE "pluginName" = 'demo' FOR UPDATE`);
      await migration.query('COMMIT');

      expect(await drop).toEqual({ dropped: ['plugin_demo_notes', 'plugin_demo_items'], skipped: [] });
    } finally {
      await migration.end();
    }
  });

  it('gives up instead of waiting behind a transaction of the removed plugin, and drops nothing', async () => {
    await runner.migrate(storageOf('demo'));
    const plugin = new Client({ connectionString: database.location });
    await plugin.connect();
    try {
      await plugin.query('BEGIN');
      await plugin.query(`SELECT * FROM "plugin_demo_items"`);

      await expect(store.dropRecordedStorage('demo', () => true)).rejects.toThrow(/lock timeout/);

      expect(await tables()).toEqual(DEMO);
      expect((await store.findRecord('demo'))?.storageRecorded).toBe(true);
    } finally {
      await plugin.query('ROLLBACK');
      await plugin.end();
    }
  });

  it('refuses to drop a table another table still references, leaving everything in place', async () => {
    await runner.migrate(storageOf('demo'));
    await sql(`CREATE TABLE "foreign_links" ("noteId" integer REFERENCES "plugin_demo_notes"("id"))`);

    await expect(store.dropRecordedStorage('demo', () => true)).rejects.toThrow();

    expect(await tables()).toEqual(DEMO);
    expect((await store.findRecord('demo'))?.storageRecorded).toBe(true);
  });

  it('leaves a recorded table another namespace claims in place and reports it', async () => {
    await runner.migrate(storageOf('demo'));

    const drop = await store.dropRecordedStorage('demo', (name) => name !== 'plugin_demo_notes');

    expect(drop).toEqual({ dropped: ['plugin_demo_items'], skipped: ['plugin_demo_notes'] });
    // The bookkeeping goes with the storage; the claimed table stays, still recorded.
    expect(await tables()).toEqual(['plugin_demo_notes']);
    expect(await store.findRecord('demo')).toMatchObject({ storageRecorded: false, tables: ['plugin_demo_notes'] });
  });

  it('moves readers to the new id, keeps colliding rows under the old id and is idempotent', async () => {
    await addReader('npm-old', 'reader-a');
    await addReader('npm-old', 'reader-b');
    await addReader('folder-old', 'reader-c');
    await addReader('new-id', 'reader-b');

    expect(await store.moveIdentity(['npm-old', 'folder-old', 'new-id'], 'new-id')).toEqual({
      readers: 2,
      bleEndpoints: 0,
    });
    expect(await readersOf('new-id')).toEqual(['reader-a', 'reader-b', 'reader-c']);
    // The device the plugin already has under its new id stays under the old one instead of breaking the unique index.
    expect(await readersOf('npm-old')).toEqual(['reader-b']);

    expect(await store.moveIdentity(['npm-old', 'folder-old'], 'new-id')).toEqual({ readers: 0, bleEndpoints: 0 });
    expect(await store.countRowsByPluginId()).toEqual(
      new Map([
        ['new-id', { readers: 3, bleEndpoints: 0 }],
        ['npm-old', { readers: 1, bleEndpoints: 0 }],
      ]),
    );
  });

  it('moves BLE endpoints unless the plugin already has the reader and address under its new id', async () => {
    await sql(`INSERT INTO "attractap" ("id", "name") VALUES (1, 'Touch')`);
    const endpoint = (pluginId: string, address: string) =>
      sql(
        `INSERT INTO "plugin_ble_endpoint" ("pluginId", "readerId", "address", "addressType", "profileId") ` +
          `VALUES ($1, 1, $2, 'public', 'p')`,
        [pluginId, address],
      );
    await endpoint('npm-old', 'AA');
    await endpoint('npm-old', 'BB');
    await endpoint('new-id', 'BB');

    expect(await store.moveIdentity(['npm-old'], 'new-id')).toEqual({ readers: 0, bleEndpoints: 1 });
    expect((await store.countRowsByPluginId()).get('new-id')).toEqual({ readers: 0, bleEndpoints: 2 });
  });

  it('records legacy ids once and deletes the record', async () => {
    await store.recordLegacyIds('demo', ['a']);
    await store.recordLegacyIds('demo', ['a', 'b']);

    expect(await store.findRecord('demo')).toMatchObject({
      namespace: null,
      storageRecorded: false,
      legacyPluginIds: ['a', 'b'],
    });

    await store.deleteRecord('demo');
    expect(await store.listRecords()).toEqual([]);
  });
});
