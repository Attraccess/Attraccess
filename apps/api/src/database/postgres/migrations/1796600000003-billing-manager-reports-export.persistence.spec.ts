import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { BillingManagerReportsExport1796600000003 } from './1796600000003-billing-manager-reports-export';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

describe('BillingManagerReportsExport1796600000003 (persistence)', () => {
  let source: DataSource;
  const migration = new BillingManagerReportsExport1796600000003();
  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const permissionsOf = async (roleKey: string): Promise<string[]> =>
    (
      await source.query(
        `SELECT rp."permissionKey" AS key FROM "role_permission" rp JOIN "role" r ON r.id = rp."roleId"
         WHERE r."key" = $1 ORDER BY rp."permissionKey"`,
        [roleKey],
      )
    ).map((row: { key: string }) => row.key);

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(BillingManagerReportsExport1796600000003);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
  });
  afterEach(() => closeTestDataSource(source));

  it('gives the Billing Manager role the permission, idempotently, and leaves other roles alone', async () => {
    const before = await permissionsOf('administrator');
    expect(await permissionsOf('billing-manager')).toEqual(['billing.manage', 'billing.read']);

    await run('up');
    await run('up');

    expect(await permissionsOf('billing-manager')).toEqual([
      'billing.manage',
      'billing.read',
      'resources.reports.export',
    ]);
    expect(await permissionsOf('administrator')).toEqual(before);
  });

  it('adds it where an admin changed the role permissions', async () => {
    await source.query(
      `DELETE FROM "role_permission" WHERE "roleId" = (SELECT id FROM "role" WHERE "key" = 'billing-manager') AND "permissionKey" = 'billing.manage'`,
    );

    await run('up');

    expect(await permissionsOf('billing-manager')).toEqual(['billing.read', 'resources.reports.export']);
  });

  it('does nothing when the role does not exist', async () => {
    await source.query(`DELETE FROM "role" WHERE "key" = 'billing-manager'`);
    const count = async () => (await source.query(`SELECT count(*)::int AS n FROM "role_permission"`))[0].n;
    const before = await count();

    await run('up');

    expect(await count()).toBe(before);
  });

  it('removes only that row on down', async () => {
    const administratorBefore = await permissionsOf('administrator');
    expect(administratorBefore).toContain('resources.reports.export');
    await run('up');

    await run('down');

    expect(await permissionsOf('billing-manager')).toEqual(['billing.manage', 'billing.read']);
    expect(await permissionsOf('administrator')).toEqual(administratorBefore);
  });

  it('is applied on a fresh database that runs every migration', async () => {
    const fresh = await createTestDataSource({ migrations: postgresMigrations, migrationsRun: true });
    try {
      const rows = await fresh.query(
        `SELECT rp."permissionKey" AS key FROM "role_permission" rp JOIN "role" r ON r.id = rp."roleId"
         WHERE r."key" = 'billing-manager'`,
      );
      expect(rows.map((row: { key: string }) => row.key)).toContain('resources.reports.export');
    } finally {
      await closeTestDataSource(fresh);
    }
  });
});
