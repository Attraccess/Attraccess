import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { ResourceFlows1796800000000 } from './1796800000000-resource-flows';

jest.setTimeout(120_000);

describe('ResourceFlows1796800000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new ResourceFlows1796800000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insertResource = async (name: string, deleted = false): Promise<number> => {
    const [{ id }] = await source.query(
      `INSERT INTO "resource" ("name", "type", "deletedAt") VALUES ($1, 'machine', $2) RETURNING "id"`,
      [name, deleted ? new Date() : null],
    );
    return id;
  };
  const insertNode = (id: string, resourceId: number | null, flowId: number | null = null) =>
    source.query(
      `INSERT INTO "resource_flow_node" ("id", "type", "data", "resourceId", "flowId", "positionX", "positionY")
       VALUES ($1, 'input.button', '{}', $2, $3, 0, 0)`,
      [id, resourceId, flowId],
    );
  const insertEdge = (id: string, resourceId: number | null, flowId: number | null = null) =>
    source.query(
      `INSERT INTO "resource_flow_edge" ("id", "source", "target", "resourceId", "flowId") VALUES ($1, 'a', 'b', $2, $3)`,
      [id, resourceId, flowId],
    );
  const insertGlobalFlow = async (name: string): Promise<number> => {
    const [{ id }] = await source.query(`INSERT INTO "flow" ("name", "enabled") VALUES ($1, false) RETURNING "id"`, [
      name,
    ]);
    return id;
  };
  const flows = () =>
    source.query(
      `SELECT "name", "description", "enabled", "scope", "resourceId" FROM "flow" ORDER BY "resourceId" NULLS LAST`,
    );
  /** Each row with the name and resource of the flow it belongs to. */
  const rows = (table: 'resource_flow_node' | 'resource_flow_edge') =>
    source.query(
      `SELECT "row"."id", "row"."resourceId", "flow"."name" AS "flow", "flow"."resourceId" AS "flowOwner"
       FROM "${table}" AS "row" JOIN "flow" ON "flow"."id" = "row"."flowId" ORDER BY "row"."id"`,
    );

  /** The data an installation has before the upgrade. */
  const seedSingleCanvases = async () => {
    await run('down');
    const laser = await insertResource('Laser');
    const edgesOnly = await insertResource('Edges only');
    const retired = await insertResource('Retired', true);
    await insertResource('Empty');
    const global = await insertGlobalFlow('Notify');
    await insertNode('l1', laser);
    await insertNode('l2', laser);
    await insertEdge('le', laser);
    await insertEdge('oe', edgesOnly);
    await insertNode('r1', retired);
    await insertNode('g1', null, global);
    await insertEdge('ge', null, global);
    return { laser, edgesOnly, retired, global };
  };

  it('moves each canvas into one "Main flow" of its resource, enabled unless the resource is deleted, and leaves global flows alone', async () => {
    const { laser, edgesOnly, retired } = await seedSingleCanvases();

    await run('up');

    const main = (resourceId: number, enabled = true) => ({
      name: 'Main flow',
      description: null,
      enabled,
      scope: 'resource',
      resourceId,
    });
    // The resource without nodes or edges gets no flow; a soft-deleted one keeps its canvas in a flow too, switched
    // off as deleting a resource does from now on.
    expect(await flows()).toEqual([
      main(laser),
      main(edgesOnly),
      main(retired, false),
      { name: 'Notify', description: null, enabled: false, scope: 'global', resourceId: null },
    ]);
    const owned = (id: string, resourceId: number) => ({ id, resourceId, flow: 'Main flow', flowOwner: resourceId });
    const global = (id: string) => ({ id, resourceId: null, flow: 'Notify', flowOwner: null });
    expect(await rows('resource_flow_node')).toEqual([
      global('g1'),
      owned('l1', laser),
      owned('l2', laser),
      owned('r1', retired),
    ]);
    expect(await rows('resource_flow_edge')).toEqual([global('ge'), owned('le', laser), owned('oe', edgesOnly)]);
  });

  it('requires a flow for every node and edge and an owner that matches the scope', async () => {
    const laser = await insertResource('Laser');

    await expect(insertNode('n', laser)).rejects.toThrow(/null value/);
    await expect(insertEdge('e', laser)).rejects.toThrow(/null value/);
    await expect(source.query(`INSERT INTO "flow" ("name", "scope") VALUES ('x', 'resource')`)).rejects.toThrow(
      /CHK_flow_owner/,
    );
    await expect(
      source.query(`INSERT INTO "flow" ("name", "scope", "resourceId") VALUES ('x', 'global', $1)`, [laser]),
    ).rejects.toThrow(/CHK_flow_owner/);
  });

  it('deletes nodes and edges with their flow, and flows with their resource', async () => {
    const { laser, edgesOnly } = await seedSingleCanvases();
    await run('up');
    const count = async (table: string) =>
      (await source.query(`SELECT COUNT(*)::int AS "count" FROM "${table}"`))[0].count;

    await source.query(`DELETE FROM "flow" WHERE "resourceId" = $1`, [edgesOnly]);
    expect(await count('resource_flow_edge')).toBe(2);

    await source.query(`DELETE FROM "resource" WHERE "id" = $1`, [laser]);
    expect((await flows()).map((flow: { resourceId: number | null }) => flow.resourceId)).not.toContain(laser);
    expect(await count('resource_flow_node')).toBe(2);
    expect(await count('resource_flow_edge')).toBe(1);
  });

  it('goes back to one canvas per resource, keeping the first flow of each', async () => {
    const { laser, global } = await seedSingleCanvases();
    await run('up');
    const [{ id: second }] = await source.query(
      `INSERT INTO "flow" ("name", "scope", "resourceId") VALUES ('Second', 'resource', $1) RETURNING "id"`,
      [laser],
    );
    await insertNode('second-node', laser, second);

    await run('down');

    expect(await source.query(`SELECT "id", "name" FROM "flow"`)).toEqual([{ id: global, name: 'Notify' }]);
    expect(await source.query(`SELECT "id", "flowId" FROM "resource_flow_node" ORDER BY "id"`)).toEqual([
      { id: 'g1', flowId: global },
      { id: 'l1', flowId: null },
      { id: 'l2', flowId: null },
      { id: 'r1', flowId: null },
    ]);
    // The old rule is back: exactly one owner per row.
    await expect(insertNode('both', laser, global)).rejects.toThrow(/CHK_resource_flow_node_owner/);
    await expect(insertEdge('none', null)).rejects.toThrow(/CHK_resource_flow_edge_owner/);
    const columns = await source.query(
      `SELECT "column_name" FROM information_schema.columns WHERE "table_name" = 'flow' AND "column_name" = 'resourceId'`,
    );
    expect(columns).toEqual([]);

    // And the upgrade works again.
    await run('up');
    expect(await rows('resource_flow_node')).toHaveLength(4);
  });
});
