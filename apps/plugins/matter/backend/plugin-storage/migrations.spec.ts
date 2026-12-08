// The migration history an installed database is brought along: versions 1 to 6 as released, version 7 leaving only
// the connection, the sidecar's storage and the history bookkeeping.
import type { PluginStorageMigrationStep } from '@attraccess/plugins-backend-sdk';
import { LEGACY_MIGRATIONS, MATTER_HISTORY } from './history';
import { MATTER_STORAGE, MATTER_TABLES } from './tables';

/** The logical tables after applying the migrations up to `version`. */
function tablesAt(version: number): string[] {
  const tables = new Set<string>();
  for (const migration of MATTER_STORAGE.migrations.filter((candidate) => candidate.version <= version)) {
    for (const step of migration.steps ?? []) {
      if (step.op === 'createTable') tables.add(step.table);
      if (step.op === 'dropTable') {
        expect(tables.has(step.table)).toBe(true);
        tables.delete(step.table);
      }
    }
  }
  return [...tables].sort();
}

const operations = (version: number) =>
  (MATTER_STORAGE.migrations[version - 1].steps ?? []).map((step: PluginStorageMigrationStep) => step.op);

describe('Matter storage migrations', () => {
  it('keeps the released history continuous and appends one version', () => {
    expect(MATTER_STORAGE.migrations.map(({ version, name }) => [version, name])).toEqual([
      [1, 'baseline'],
      [2, 'lookup-indexes'],
      [3, 'node-administrators'],
      [4, 'subscription-health'],
      [5, 'energy-counter-events'],
      [6, 'command-execution'],
      [7, 'one-source-of-truth'],
      [8, 'battery-notifications'],
    ]);
    expect(MATTER_STORAGE.migrations.slice(0, 6)).toEqual(MATTER_HISTORY);
    expect(MATTER_STORAGE.adoption).toEqual({ legacyMigrations: LEGACY_MIGRATIONS, namespace: 'matter' });
    expect(LEGACY_MIGRATIONS).toHaveLength(3);
  });

  it('ends with exactly the declared tables: connection, sidecar storage, history bookkeeping and battery notices', () => {
    expect(tablesAt(7)).toEqual(['connection', 'historyKeys', 'matterStorage', 'nodeHistory', 'streamPosition']);
    expect(tablesAt(8)).toEqual(Object.keys(MATTER_TABLES).sort());
    expect(operations(8)).toEqual(['createTable', 'createTable']);
  });

  it('drops every former table of devices, backups and keys, without a data step', () => {
    const dropped = tablesAt(6).filter((name) => !tablesAt(7).includes(name));
    expect(dropped).toHaveLength(12);
    expect(operations(7).filter((op) => op === 'dropTable')).toHaveLength(12);
    expect(MATTER_STORAGE.migrations.some((migration) => migration.data)).toBe(false);
  });

  it('keeps the connection settings in the table an installed 1.x database has', () => {
    expect(MATTER_TABLES.connection.physicalName).toBe('plugin_matter_connection');
  });
});
