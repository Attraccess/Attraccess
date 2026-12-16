import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { FlowEditorMode1797300000000 } from './1797300000000-flow-editor-mode';

jest.setTimeout(120_000);

const control = (action: string, extra: Record<string, unknown> = {}) => ({
  provider: 'custom',
  deviceId: 'plug',
  parts: ['main'],
  action,
  failureBehavior: 'fail-flow',
  ...extra,
});

describe('FlowEditorMode1797300000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new FlowEditorMode1797300000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insertResource = async (name: string, type: 'machine' | 'door'): Promise<number> => {
    const [{ id }] = await source.query(`INSERT INTO "resource" ("name", "type") VALUES ($1, $2) RETURNING "id"`, [
      name,
      type,
    ]);
    return id;
  };
  const insertFlow = async (name: string, resourceId: number | null): Promise<number> => {
    const columns = resourceId === null ? `("name")` : `("name", "scope", "resourceId")`;
    const values = resourceId === null ? `($1)` : `($1, 'resource', $2)`;
    const [{ id }] = await source.query(
      `INSERT INTO "flow" ${columns} VALUES ${values} RETURNING "id"`,
      resourceId === null ? [name] : [name, resourceId],
    );
    return id;
  };
  const node = (flowId: number, resourceId: number | null, id: string, type: string, data: unknown = {}) =>
    source.query(
      `INSERT INTO "resource_flow_node" ("id", "type", "data", "resourceId", "flowId", "positionX", "positionY")
       VALUES ($1, $2, $3, $4, $5, 0, 0)`,
      [id, type, JSON.stringify(data), resourceId, flowId],
    );
  const edge = (flowId: number, resourceId: number | null, id: string, from: string, to: string) =>
    source.query(
      `INSERT INTO "resource_flow_edge" ("id", "source", "sourceHandle", "target", "targetHandle", "resourceId", "flowId")
       VALUES ($1, $2, 'output', $3, 'input', $4, $5)`,
      [id, from, to, resourceId, flowId],
    );
  /** A start trigger that switches the plug on. */
  const fittingFlow = async (name: string, resourceId: number | null, prefix: string) => {
    const flowId = await insertFlow(name, resourceId);
    await node(flowId, resourceId, `${prefix}-t`, 'input.resource.usage.started');
    await node(flowId, resourceId, `${prefix}-c`, 'output.device.control', control('on', { label: 'Laser plug' }));
    await edge(flowId, resourceId, `${prefix}-e`, `${prefix}-t`, `${prefix}-c`);
    return flowId;
  };
  const modes = async () =>
    Object.fromEntries(
      (await source.query(`SELECT "name", "editorMode" FROM "flow"`)).map(
        (row: { name: string; editorMode: string }) => [row.name, row.editorMode],
      ),
    );

  it('makes machine flows that fit the wizard simple, and all others advanced', async () => {
    await run('down');
    const machine = await insertResource('Laser', 'machine');
    const door = await insertResource('Door', 'door');
    await fittingFlow('fits', machine, 'a');
    await fittingFlow('door', door, 'b');
    await fittingFlow('global', null, 'c');
    await insertFlow('empty', machine);

    const extra = await fittingFlow('extra node', machine, 'd');
    await node(extra, machine, 'd-x', 'processing.wait', { seconds: 3 });
    const tweaked = await fittingFlow('tweaked', machine, 'e');
    await source.query(`UPDATE "resource_flow_node" SET "data" = $1 WHERE "id" = 'e-c'`, [
      JSON.stringify(control('on', { failureBehavior: 'log-and-continue' })),
    ]);
    const malformed = await insertFlow('malformed', machine);
    await node(malformed, machine, 'f-c', 'output.device.control', null);
    await node(malformed, machine, 'f-d', 'output.device.control', ['not', 'an', 'object']);
    const stopped = await insertFlow('stopped', machine);
    await source.query(
      `UPDATE "flow" SET "stopped" = '{"stoppedAt":"2026-01-01T00:00:00Z","problems":[]}' WHERE id = $1`,
      [stopped],
    );
    expect(extra).not.toBe(tweaked);

    await run('up');

    expect(await modes()).toEqual({
      fits: 'simple',
      empty: 'simple',
      door: 'advanced',
      global: 'advanced',
      'extra node': 'advanced',
      tweaked: 'advanced',
      malformed: 'advanced',
      stopped: 'advanced',
    });
  });

  it('removes the column when going down', async () => {
    await run('down');
    const columns = await source.query(
      `SELECT 1 FROM information_schema.columns WHERE table_name = 'flow' AND column_name = 'editorMode'`,
    );
    expect(columns).toEqual([]);
    await run('up');
  });
});
