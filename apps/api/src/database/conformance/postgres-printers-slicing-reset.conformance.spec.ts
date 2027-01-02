import type { CompiledPluginStorage } from '../../plugin-system/plugin-storage/storage-model';
import { compilePluginStorage } from '../../plugin-system/plugin-storage/storage-schema';
import {
  type BundledPluginStorage,
  loadBundledPlugins,
  PRINTERS_ENTRY,
} from './plugin-storage/bundled-plugins.test-fixture';
import { tablesInOrder, writeRow } from './plugin-storage/legacy-adoption.test-fixture';
import { postgresStorageFixture, removePostgresTemplate } from './plugin-storage/postgres-plugin-storage.test-fixture';
import type { StorageDatabase } from './plugin-storage/storage-fixture';

jest.setTimeout(120_000);

type Row = Record<string, unknown>;
type Tables = Record<string, { find(query?: object): Promise<Row[]>; insert(row: object): Promise<Row> }>;

/** Printers storage version 3 on real PostgreSQL: slicing is set up again, and nothing else a person made goes. */
describe('printers storage version 3: slicing choices (postgres)', () => {
  let plugin: BundledPluginStorage;
  let history: CompiledPluginStorage;
  let db: StorageDatabase;

  beforeAll(async () => {
    [plugin] = await loadBundledPlugins(PRINTERS_ENTRY);
    db = await postgresStorageFixture.create();
    history = compilePluginStorage('printers', plugin.storage, { reservedTables: db.coreTables() });
  });

  afterAll(async () => {
    await db?.close();
    await removePostgresTemplate();
  });

  const upTo = (version: number): CompiledPluginStorage => {
    const index = history.migrations.findIndex((migration) => migration.version === version);
    return {
      ...history,
      migrations: history.migrations.slice(0, index + 1),
      tables: history.migrations[index].schemaAfter,
    };
  };
  const tablesOf = async (storage: CompiledPluginStorage): Promise<Tables> =>
    (await db.connect()).contexts('printers', storage).storage.open(plugin.storage as never) as never as Tables;

  it('keeps printers, uploads, models and profiles, and drops slicing setups and results', async () => {
    const version2 = upTo(2);
    await db.engine.migrate(version2);
    const before = await tablesOf(version2);
    const written = new Map<string, Row>();
    for (const table of tablesInOrder(version2, version2.tables)) {
      const row = writeRow(table, written);
      if (table.logical === 'files') {
        // A result of the slicer, and the upload the rows after it belong to.
        await before.files.insert(row);
        Object.assign(row, { projectId: null, input: null, setup: null });
      }
      written.set(table.logical, await before[table.logical].insert(row));
    }
    expect(await before.files.find()).toHaveLength(2);

    expect(await db.engine.migrate(upTo(3))).toEqual({ pending: [3], adopt: false });

    const after = await tablesOf(upTo(3));
    for (const kept of ['printers', 'prints', 'filePrinters', 'settings', 'slicerSettings', 'sliceProjects'])
      expect([kept, await after[kept].find()]).toEqual([kept, [written.get(kept)]]);
    expect(await after.files.find()).toEqual([{ ...written.get('files'), made: null }]);
    expect(await after.slicerProfiles.find()).toEqual([{ ...written.get('slicerProfiles'), info: null }]);
    expect(await after.printerSlicing.find()).toEqual([
      { ...written.get('printerSlicing'), setup: null, machine: null },
    ]);
    expect([await after.slicePlates.find(), await after.sliceJobs.find()]).toEqual([[], []]);
  });
});
