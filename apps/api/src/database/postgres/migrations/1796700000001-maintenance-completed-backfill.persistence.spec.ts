import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { MaintenanceCompletedBackfill1796700000001 } from './1796700000001-maintenance-completed-backfill';
import { postgresMigrations } from './index';

jest.setTimeout(120_000);

describe('MaintenanceCompletedBackfill1796700000001 (persistence)', () => {
  let source: DataSource;
  const migration = new MaintenanceCompletedBackfill1796700000001();
  const run = async (direction: 'up' | 'down') => {
    const runner = source.createQueryRunner();
    try {
      await migration[direction](runner);
    } finally {
      await runner.release();
    }
  };
  const insert = (reason: string, start: string, end: string | null, completedAt: string | null = null) =>
    source.query(
      `INSERT INTO "resource_maintenance" ("resourceId", "startTime", "endTime", "completedAt", "reason")
       VALUES (1, now() + $1::interval, now() + $2::interval, now() + $3::interval, $4)`,
      [start, end, completedAt, reason],
    );
  const rows = async () =>
    Object.fromEntries(
      (
        await source.query(
          `SELECT "reason", "endTime", "completedAt", "completedByUserId" FROM "resource_maintenance" ORDER BY "id"`,
        )
      ).map((row: { reason: string }) => [row.reason, row]),
    );

  beforeEach(async () => {
    const index = postgresMigrations.indexOf(MaintenanceCompletedBackfill1796700000001);
    source = await createTestDataSource({ migrations: postgresMigrations.slice(0, index), migrationsRun: true });
    await source.query(`INSERT INTO "resource" (id, name, type) VALUES (1, 'Lathe', 'machine')`);
  });
  afterEach(() => closeTestDataSource(source));

  it('marks rows whose end has passed as completed at that end and leaves every other row alone', async () => {
    await insert('ended', '-3 days', '-2 days');
    await insert('running-with-future-end', '-26 hours', '2 days');
    await insert('open-ended', '-1 day', null);
    await insert('upcoming', '1 day', '2 days');
    await insert('already-completed', '-5 days', '-4 days', '-4 days 1 hour');
    const before = await rows();

    await run('up');
    const after = await rows();

    expect(after['ended'].completedAt).toEqual(before['ended'].endTime);
    expect(after['ended'].completedByUserId).toBeNull();
    for (const untouched of ['running-with-future-end', 'open-ended', 'upcoming', 'already-completed']) {
      expect(after[untouched]).toEqual(before[untouched]);
    }
  });

  it('is idempotent and its down changes nothing', async () => {
    await insert('ended', '-3 days', '-2 days');
    await run('up');
    const once = await rows();

    await run('up');
    await run('down');

    expect(await rows()).toEqual(once);
  });

  it('is registered with the other migrations', () => {
    expect(postgresMigrations).toContain(MaintenanceCompletedBackfill1796700000001);
  });
});
