import { Client } from 'pg';
import { definePluginStorage, f, step, table } from '@attraccess/plugins-backend-sdk';
import { createTestDatabaseLocation, type TestDatabaseLocation } from '../../../test-utils/test-database';
import { compilePluginStorage } from '../../../plugin-system/plugin-storage/storage-schema';
import { StorageMigrationRunner } from '../../../plugin-system/plugin-storage/storage-migration-runner';
import { postgresStorageDdl } from './postgres-storage-ddl';
import { PostgresPluginDataStore } from './postgres-plugin-data-store';
import { PostgresStorageMigrationDriver } from './postgres-storage-migration-driver';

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
  const tables = async () =>
    (
      await sql<{ name: string }>(
        `SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' ` +
          `AND table_name LIKE 'plugin_demo%' ORDER BY 1`,
      )
    ).map((row) => row.name);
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

  it('drops exactly the recorded tables, never those of a longer namespace that shares the prefix', async () => {
    await runner.migrate(storageOf('demo'));
    await runner.migrate(storageOf('demo-extra'));
    const drop = await store.dropRecordedStorage('demo', (name) => !name.startsWith('plugin_demo_extra'));

    expect(drop).toEqual({ dropped: ['plugin_demo_notes', 'plugin_demo_items'], skipped: [] });
    expect(await tables()).toEqual(['plugin_demo_extra_items', 'plugin_demo_extra_notes']);
    expect(await store.findRecord('demo')).toMatchObject({ storageRecorded: false, tables: [] });
    expect((await store.findRecord('demo-extra'))?.storageRecorded).toBe(true);
  });

  it('refuses to drop a table another table still references, leaving everything in place', async () => {
    await runner.migrate(storageOf('demo'));
    await sql(`CREATE TABLE "foreign_links" ("noteId" integer REFERENCES "plugin_demo_notes"("id"))`);

    await expect(store.dropRecordedStorage('demo', () => true)).rejects.toThrow();

    expect(await tables()).toEqual(['plugin_demo_items', 'plugin_demo_notes']);
    expect((await store.findRecord('demo'))?.storageRecorded).toBe(true);
  });

  it('leaves a recorded table another namespace claims in place and reports it', async () => {
    await runner.migrate(storageOf('demo'));

    const drop = await store.dropRecordedStorage('demo', (name) => name !== 'plugin_demo_notes');

    expect(drop).toEqual({ dropped: ['plugin_demo_items'], skipped: ['plugin_demo_notes'] });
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
