import type { CompiledPluginStorage } from '../../plugin-system/plugin-storage/storage-model';
import { compilePluginStorage } from '../../plugin-system/plugin-storage/storage-schema';
import { type BundledPluginStorage, loadBundledPlugins } from './plugin-storage/bundled-plugins.test-fixture';
import { tablesInOrder, writeRow } from './plugin-storage/legacy-adoption.test-fixture';
import { postgresStorageFixture, removePostgresTemplate } from './plugin-storage/postgres-plugin-storage.test-fixture';
import type { StorageDatabase } from './plugin-storage/storage-fixture';

jest.setTimeout(120_000);

type Row = Record<string, unknown>;
type Tables = Record<string, { find(query?: object): Promise<Row[]>; insert(row: object): Promise<Row> }>;

/** What storage version 6 takes away: the records of the former update, rotation and connection-change procedures. */
const REMOVED_TABLES = ['runtimeUpdates', 'management', 'credentialRotations', 'networkChanges'];
const REMOVED_FIELDS: Record<string, string[]> = {
  commissioningSessions: [
    'dockerProvisionState',
    'platformReport',
    'codesysState',
    'progressPercent',
    'progressDetail',
    'auditLog',
    'failureReason',
  ],
  managedAccess: ['token', 'keyFingerprint'],
  configurationDrafts: ['reviewedHash'],
  configurationRevisions: ['rejectionAcknowledgedAt', 'rejectionAcknowledgedBy'],
};

/** WAGO storage version 6 on real PostgreSQL, over a version 5 database with a row in every table. */
describe('WAGO storage version 6: simpler controller management (postgres)', () => {
  let plugin: BundledPluginStorage;
  let head: CompiledPluginStorage;
  let version5: CompiledPluginStorage;
  let version6: CompiledPluginStorage;
  let db: StorageDatabase;

  const upTo = (version: number): CompiledPluginStorage => {
    const index = head.migrations.findIndex((migration) => migration.version === version);
    return { ...head, migrations: head.migrations.slice(0, index + 1), tables: head.migrations[index].schemaAfter };
  };

  beforeAll(async () => {
    plugin = (await loadBundledPlugins()).find((candidate) => candidate.name === 'wago') as BundledPluginStorage;
    db = await postgresStorageFixture.create();
    head = compilePluginStorage('wago', plugin.storage, { reservedTables: db.coreTables() });
    version5 = upTo(5);
    version6 = upTo(6);
  });

  afterAll(async () => {
    await db?.close();
    await removePostgresTemplate();
  });

  const tablesOf = async (storage: CompiledPluginStorage): Promise<Tables> =>
    (await db.connect()).contexts('wago', storage).storage.open(plugin.storage as never) as never as Tables;

  it('keeps controllers, configurations, history, access and broker logins, and frees every controller', async () => {
    await db.engine.migrate(version5);
    const before = await tablesOf(version5);
    const written = new Map<string, Row>();
    for (const table of tablesInOrder(version5, version5.tables)) {
      const row = writeRow(table, written);
      // The state access had before version 6: nothing but `root-key` is usable, so the controller asks for a setup.
      if (table.logical === 'managedAccess') row.state = 'managed';
      if (table.logical === 'deviceOperations') row.leaseUntil = new Date(Date.now() + 30 * 60_000);
      written.set(table.logical, await before[table.logical].insert(row));
    }
    const physical = (name: string) => version5.tables.get(name)?.physical as string;
    expect([...written.keys()]).toEqual(expect.arrayContaining([...REMOVED_TABLES, 'mqttCredentialRetirements']));

    expect(await db.engine.migrate(version6)).toEqual({ pending: [6], adopt: false });

    const after = await tablesOf(version6);
    for (const [name, row] of written) {
      if (REMOVED_TABLES.includes(name)) continue;
      const kept = Object.entries(row).filter(([field]) => !REMOVED_FIELDS[name]?.includes(field));
      // A server that stopped mid-operation left its lease behind; nothing of it runs after the upgrade.
      const lease = name === 'deviceOperations' ? { leaseUntil: null } : {};
      expect([name, await after[name].find()]).toEqual([name, [{ ...Object.fromEntries(kept), ...lease }]]);
    }
    expect(await after.managedAccess.find()).toMatchObject([{ state: 'managed' }]);
    expect(await after.controllerChanges.find()).toEqual([]);
    const tables = await db.tables();
    for (const name of REMOVED_TABLES) expect(tables).not.toContain(physical(name));
    // The change records of a controller go with it.
    const controllerId = (written.get('controllers') as Row).id;
    const change = { controllerId, kind: 'update', state: 'failed', metadata: '{}', updatedAt: 'now' };
    await expect(after.controllerChanges.insert(change)).resolves.toEqual(change);
  });
});
