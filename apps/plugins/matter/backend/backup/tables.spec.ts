import { MATTER_STORAGE } from '../plugin-storage/tables';
import { createHarness, nodeRow } from '../testing/devices-harness.test-utils';
import { PLUGIN_TABLES, readTables, replaceTables, tableColumns } from './tables';

/**
 * The plugin tables a backup deliberately leaves out: the backups themselves, the recovery keys (never in a backup),
 * the connection settings (an encrypted credential bound to this host), and the runtime state of ATT-1004: node health
 * (rebuilt from the next reports), the stream position (meaningless for a restored sidecar) and the dedup ledger (it
 * guards the audit log, which a restore does not roll back).
 */
const NOT_BACKED_UP = [
  'plugin_matter_backups',
  'plugin_matter_recovery_keys',
  'plugin_matter_connection',
  'plugin_matter_node_health',
  'plugin_matter_stream_position',
  'plugin_matter_dedup_keys',
];

describe('the tables a backup carries', () => {
  const backedUp = PLUGIN_TABLES.map(([name]) => name);

  it('covers every declared table, or excludes it on purpose', () => {
    // Tables added after 1.x carry no physicalName: the host derives `plugin_<namespace>_<table>`.
    const derived = (logical: string) => `plugin_matter_${logical.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`)}`;
    const declared = Object.entries(MATTER_STORAGE.tables).map(
      ([logical, table]) => (table.physicalName as string | undefined) ?? derived(logical),
    );
    expect(declared).toHaveLength(Object.keys(MATTER_STORAGE.tables).length);
    expect([...declared].sort()).toEqual([...backedUp, ...NOT_BACKED_UP].sort());
  });

  it('names the columns of the 1.x layout, so a backup made before the port still restores', () => {
    const columns = tableColumns();
    expect([...(columns.get('plugin_matter_nodes') ?? [])]).toEqual(
      expect.arrayContaining(['fabric_ref', 'lifecycle_state', 'detached_reason', 'created_at']),
    );
    expect(columns.get('plugin_matter_commands')).toContain('request_id');
    expect(columns.get('plugin_matter_fabrics')).toContain('fabric_generation');
  });
});

describe('restoring nodes across the version 3 columns', () => {
  it('restores a row from before version 3 (no administrators columns) with null, and a new one as it is', async () => {
    const h = await createHarness();
    await h.tables.nodes.insert(
      nodeRow({ id: 'new', nodeId: '7', administrators: '[{"fabricIndex":1}]', attestationOverridden: true }),
    );
    const written = await readTables(h.tables);
    expect(written['plugin_matter_nodes'][0]).toMatchObject({ attestation_overridden: true });
    const old = { ...written['plugin_matter_nodes'][0], id: 'old', node_id: '8' };
    delete (old as Record<string, unknown>)['administrators'];
    delete (old as Record<string, unknown>)['attestation_overridden'];
    await replaceTables(h.tables, { ...written, plugin_matter_nodes: [written['plugin_matter_nodes'][0], old] });
    expect(await h.tables.nodes.get('old')).toMatchObject({ administrators: null, attestationOverridden: null });
    expect(await h.tables.nodes.get('new')).toMatchObject({ attestationOverridden: true });
  });

  it('accepts the new removal reasons', async () => {
    const h = await createHarness();
    await h.tables.nodes.insert(
      nodeRow({ id: 'gone', lifecycleState: 'removed', removalReason: 'forced_from_fabric', removedAt: 't' }),
    );
    const written = await readTables(h.tables);
    await expect(replaceTables(h.tables, written)).resolves.toBeUndefined();
  });
});

describe('restoring a backup from before storage version 5', () => {
  it('drops the superseded unnamed state rows and rewrites legacy profile keys again', async () => {
    const h = await createHarness();
    for (const stateKey of ['electricalPowerMeasurement.attr4', 'electricalPowerMeasurement.voltage']) {
      await h.tables.endpointState.insert({
        id: stateKey,
        endpointRef: 'e1',
        stateKey,
        updatedAt: 't',
      } as never);
    }
    const written = await readTables(h.tables);
    await replaceTables(h.tables, written);
    expect((await h.tables.endpointState.find({})).map((row) => row.stateKey)).toEqual([
      'electricalPowerMeasurement.voltage',
    ]);
  });
});
