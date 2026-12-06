import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { postgresMigrations } from './index';
import { FlowVariables1796900000000 } from './1796900000000-flow-variables';

jest.setTimeout(120_000);

describe('FlowVariables1796900000000 (persistence)', () => {
  let source: DataSource;

  beforeEach(async () => {
    source = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await new FlowVariables1796900000000()[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insertResource = async (name: string): Promise<number> => {
    const [{ id }] = await source.query(
      `INSERT INTO "resource" ("name", "type") VALUES ($1, 'machine') RETURNING "id"`,
      [name],
    );
    return id;
  };
  const insertFlow = async (resourceId: number): Promise<number> => {
    const [{ id }] = await source.query(
      `INSERT INTO "flow" ("name", "enabled", "scope", "resourceId") VALUES ('Main flow', true, 'resource', $1) RETURNING "id"`,
      [resourceId],
    );
    return id;
  };
  const insertVariable = (
    scope: string,
    key: string,
    value: string,
    owner: { resourceId?: number | null; flowId?: number | null; updatedAt?: string } = {},
  ) =>
    source.query(
      `INSERT INTO "resource_flow_variable" ("scope", "resourceId", ${owner.flowId === undefined ? '' : '"flowId", '}"key", "value", "valueType", "updatedAt")
       VALUES ($1, $2, ${owner.flowId === undefined ? '' : '$6, '}$3, $4, 'string', $5)`,
      [
        scope,
        owner.resourceId ?? null,
        key,
        value,
        owner.updatedAt ?? new Date().toISOString(),
        ...(owner.flowId === undefined ? [] : [owner.flowId]),
      ],
    );
  const variables = () =>
    source.query(
      `SELECT "scope", "resourceId", "flowId", "key", "value" FROM "resource_flow_variable" ORDER BY "scope", "key", "value"`,
    );

  /** The schema before this migration, holding what an installation may have. */
  const seedOldInstallation = async () => {
    await run('down');
    const resourceId = await insertResource('Laser');
    await insertVariable('resource', 'mode', 'resource-a', { resourceId });
    // PostgreSQL treats NULLs as distinct, so the old constraint let these through.
    await insertVariable('global', 'dup', 'older', { updatedAt: '2026-01-01T00:00:00Z' });
    await insertVariable('global', 'dup', 'newest', { updatedAt: '2026-03-01T00:00:00Z' });
    await insertVariable('global', 'dup', 'middle', { updatedAt: '2026-02-01T00:00:00Z' });
    await insertVariable('global', 'single', 'kept');
    return resourceId;
  };

  it('keeps every variable, merges duplicated global keys to the newest and adds the flow scope', async () => {
    const resourceId = await seedOldInstallation();

    await run('up');

    expect(await variables()).toEqual([
      { scope: 'global', resourceId: null, flowId: null, key: 'dup', value: 'newest' },
      { scope: 'global', resourceId: null, flowId: null, key: 'single', value: 'kept' },
      { scope: 'resource', resourceId, flowId: null, key: 'mode', value: 'resource-a' },
    ]);
  });

  it('holds one value per key in each scope and flow, and refuses a second global one', async () => {
    const resourceId = await insertResource('Laser');
    const first = await insertFlow(resourceId);
    const second = await insertFlow(resourceId);

    await insertVariable('flow', 'x', 'first', { flowId: first });
    await insertVariable('flow', 'x', 'second', { flowId: second });
    await insertVariable('resource', 'x', 'resource', { resourceId });
    await insertVariable('global', 'x', 'global');

    await expect(insertVariable('flow', 'x', 'again', { flowId: first })).rejects.toThrow(
      /UQ_resource_flow_variable_flow_key/,
    );
    await expect(insertVariable('resource', 'x', 'again', { resourceId })).rejects.toThrow(
      /UQ_resource_flow_variable_resource_key/,
    );
    await expect(insertVariable('global', 'x', 'again')).rejects.toThrow(/UQ_resource_flow_variable_global_key/);
    expect(await variables()).toHaveLength(4);
  });

  it('deletes the variables of a deleted flow and refuses an owner that does not match the scope', async () => {
    const resourceId = await insertResource('Laser');
    const flowId = await insertFlow(resourceId);
    await insertVariable('flow', 'x', 'value', { flowId });
    await insertVariable('resource', 'y', 'stays', { resourceId });

    await expect(insertVariable('flow', 'z', 'v', { flowId, resourceId })).rejects.toThrow(
      /CHK_resource_flow_variable_owner/,
    );
    await expect(insertVariable('global', 'z', 'v', { resourceId })).rejects.toThrow(
      /CHK_resource_flow_variable_owner/,
    );
    await source.query(`DELETE FROM "flow" WHERE "id" = $1`, [flowId]);

    expect(await variables()).toEqual([{ scope: 'resource', resourceId, flowId: null, key: 'y', value: 'stays' }]);
  });

  it('goes down by dropping the flow variables and keeping the rest', async () => {
    const resourceId = await insertResource('Laser');
    const flowId = await insertFlow(resourceId);
    await insertVariable('flow', 'x', 'value', { flowId });
    await insertVariable('resource', 'y', 'stays', { resourceId });
    await insertVariable('global', 'g', 'stays');

    await run('down');

    expect(
      await source.query(`SELECT "scope", "resourceId", "key", "value" FROM "resource_flow_variable" ORDER BY "scope"`),
    ).toEqual([
      { scope: 'global', resourceId: null, key: 'g', value: 'stays' },
      { scope: 'resource', resourceId, key: 'y', value: 'stays' },
    ]);
    await run('up');
  });

  it('brings the old unique constraint back going down, so a resource key is refused twice again', async () => {
    const resourceId = await insertResource('Laser');
    await run('down');

    await insertVariable('resource', 'x', 'first', { resourceId });
    await expect(insertVariable('resource', 'x', 'again', { resourceId })).rejects.toThrow(
      /UQ_resource_flow_variable_scope_resource_key/,
    );
    expect(
      await source.query(
        `SELECT "indexname" FROM "pg_indexes" WHERE "tablename" = 'resource_flow_variable' AND "indexname" LIKE 'UQ_%' ORDER BY "indexname"`,
      ),
    ).toEqual([{ indexname: 'UQ_resource_flow_variable_scope_resource_key' }]);
    await run('up');
  });

  it('refuses a resource variable that also names a flow', async () => {
    const resourceId = await insertResource('Laser');
    const flowId = await insertFlow(resourceId);

    await expect(insertVariable('resource', 'x', 'v', { resourceId, flowId })).rejects.toThrow(
      /CHK_resource_flow_variable_owner/,
    );
    await expect(insertVariable('flow', 'x', 'v', { flowId: null })).rejects.toThrow(
      /CHK_resource_flow_variable_owner/,
    );
    expect(await variables()).toEqual([]);
  });

  it('keeps the row with the higher id when duplicate global rows were updated at the same moment', async () => {
    await run('down');
    const at = '2026-03-01T00:00:00Z';
    await insertVariable('global', 'tie', 'lower id', { updatedAt: at });
    await insertVariable('global', 'tie', 'higher id', { updatedAt: at });
    const [{ id: higherId }] = await source.query(
      `SELECT MAX("id") AS "id" FROM "resource_flow_variable" WHERE "key" = 'tie'`,
    );

    await run('up');

    expect(await source.query(`SELECT "id", "value" FROM "resource_flow_variable" WHERE "key" = 'tie'`)).toEqual([
      { id: higherId, value: 'higher id' },
    ]);
  });
});
