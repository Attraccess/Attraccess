import type { CompiledPluginStorage } from '../../plugin-system/plugin-storage/storage-model';
import { compilePluginStorage } from '../../plugin-system/plugin-storage/storage-schema';
import { type BundledPluginStorage, loadBundledPlugins } from './plugin-storage/bundled-plugins.test-fixture';
import { tablesInOrder, writeRow } from './plugin-storage/legacy-adoption.test-fixture';
import { postgresStorageFixture, removePostgresTemplate } from './plugin-storage/postgres-plugin-storage.test-fixture';
import type { StorageDatabase } from './plugin-storage/storage-fixture';

jest.setTimeout(120_000);

type Row = Record<string, unknown>;
type Tables = Record<string, { find(query?: object): Promise<Row[]>; insert(row: object): Promise<Row> }>;

/**
 * WAGO storage versions 4 and 5 on real PostgreSQL. Version 4 adds the CC100 variant columns: every controller and
 * session from before it was a 751-9301, so the column default fills them. Version 5 adds the empty columns of the setup
 * attempt; nothing else changes.
 */
describe('WAGO storage version 4: CC100 variants (postgres)', () => {
  let plugin: BundledPluginStorage;
  let head: CompiledPluginStorage;
  let version3: CompiledPluginStorage;
  let db: StorageDatabase;

  beforeAll(async () => {
    plugin = (await loadBundledPlugins()).find((candidate) => candidate.name === 'wago') as BundledPluginStorage;
    db = await postgresStorageFixture.create();
    head = compilePluginStorage('wago', plugin.storage, { reservedTables: db.coreTables() });
    const index = head.migrations.findIndex((migration) => migration.version === 3);
    version3 = { ...head, migrations: head.migrations.slice(0, index + 1), tables: head.migrations[index].schemaAfter };
  });

  afterAll(async () => {
    await db?.close();
    await removePostgresTemplate();
  });

  const tablesOf = async (storage: CompiledPluginStorage): Promise<Tables> =>
    (await db.connect()).contexts('wago', storage).storage.open(plugin.storage as never) as never as Tables;

  it('backfills existing controllers and sessions with 751-9301 and leaves new rows unknown', async () => {
    expect(head.migrations.at(-1)?.version).toBe(6);
    await db.engine.migrate(version3);
    const before = await tablesOf(version3);
    const written = new Map<string, Row>();
    for (const table of tablesInOrder(version3, version3.tables)) {
      if (!['controllers', 'commissioningSessions'].includes(table.logical)) continue;
      written.set(table.logical, await before[table.logical].insert(writeRow(table, written)));
    }
    const controller = written.get('controllers') as Row;
    const session = written.get('commissioningSessions') as Row;
    expect(controller).not.toHaveProperty('controllerModel');

    expect(await db.engine.migrate(head)).toEqual({ pending: [4, 5, 6], adopt: false });

    const after = await tablesOf(head);
    expect(await after.controllers.find()).toEqual([{ ...controller, controllerModel: '751-9301' }]);
    // Version 6 drops these; everything else of the session survives.
    const dropped = [
      'auditLog',
      'codesysState',
      'dockerProvisionState',
      'failureReason',
      'platformReport',
      'progressDetail',
      'progressPercent',
    ];
    const kept = Object.fromEntries(Object.entries(session).filter(([column]) => !dropped.includes(column)));
    expect(await after.commissioningSessions.find()).toEqual([
      {
        ...kept,
        controllerModel: '751-9301',
        hostKeyType: null,
        setupKey: null,
        erasedAt: null,
        stopRequestedAt: null,
        stepStartedAt: null,
        failure: null,
        createdDevice: null,
      },
    ]);

    const fresh = await after.commissioningSessions.insert({
      ...kept,
      id: undefined,
      hardwareId: 'cc100-new',
      controllerModel: null,
      hostKeyType: 'ECDSA',
    });
    expect(fresh).toMatchObject({ controllerModel: null, hostKeyType: 'ECDSA' });
    const columns = await db.columns('plugin_wago_controllers');
    expect(columns.map((column) => column.name)).toContain('controller_model');
  });
});
