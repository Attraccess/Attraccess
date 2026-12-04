import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { ResourceMaintenance } from '@attraccess/database-entities';
import { resourceMetrics } from '../../../scada/snapshot/resource-metrics';
import { options, resourceInput } from '../../../scada/snapshot/resource-metrics.test-fixture';
import { LAST_SESSIONS, TypeOrmScadaSnapshotStore } from './typeorm-scada-snapshot.store';

jest.setTimeout(120_000);

const DOOR_ACTIONS = 20_000;

/** A door: thousands of ended door actions, and one real session long before them. */
describe('TypeOrmScadaSnapshotStore last session of a resource (persistence)', () => {
  let source: DataSource;

  beforeAll(async () => {
    source = await createTestDataSource();
    await source.query(`INSERT INTO "user" (id, username, email) VALUES (1, 'ada', 'ada@example.com')`);
    await source.query(
      `INSERT INTO "resource" (id, name, type) VALUES (1, 'Front door', 'door'), (2, 'Laser', 'machine')`,
    );
    await source.query(
      `INSERT INTO "resource_usage" ("usageAction", "resourceId", "userId", "startTime", "endTime", "isFinalized")
       VALUES ('usage', 1, 1, now() - interval '400 days', now() - interval '399 days', true),
              ('usage', 2, 1, now() - interval '2 hours', now() - interval '1 hour', true)`,
    );
    await source.query(
      `INSERT INTO "resource_usage" ("usageAction", "resourceId", "userId", "startTime", "endTime", "isFinalized")
       SELECT 'door.unlock', 1, 1, now() - make_interval(mins => n), now() - make_interval(mins => n), true
       FROM generate_series(1, $1) AS n`,
      [DOOR_ACTIONS],
    );
    await source.query('ANALYZE "resource_usage"');
  });
  afterAll(() => closeTestDataSource(source));

  it('finds the newest ended session behind the door actions', async () => {
    const rows = await new TypeOrmScadaSnapshotStore(source.manager).resources([1, 2]);

    expect(rows.map((row) => [row.id, row.lastSession?.endTime.getTime()])).toEqual([
      [1, expect.any(Number)],
      [2, expect.any(Number)],
    ]);
    const door = rows.find((row) => row.id === 1);
    expect(Date.now() - (door?.lastSession?.endTime.getTime() ?? 0)).toBeGreaterThan(398 * 86_400_000);
  });

  it('reads it from the index of ended sessions, without walking through the door actions', async () => {
    const plan = (await source.query(`EXPLAIN (ANALYZE, FORMAT JSON) ${LAST_SESSIONS}`, [[1]])) as Array<{
      'QUERY PLAN': unknown;
    }>;
    const text = JSON.stringify(plan[0]['QUERY PLAN']);

    expect(text).toContain('IDX_resource_usage_ended_sessions');
    // Rows the scan read and then dropped: with the generic (resourceId, endTime) index this is every door action.
    const removed = [...text.matchAll(/"Rows Removed by Filter":(\d+)/g)].map((match) => Number(match[1]));
    expect(Math.max(0, ...removed)).toBeLessThan(DOOR_ACTIONS);
  });
});

/** Maintenance is active while started and unfinished (completedAt unset); its estimated end plays no part. */
describe('TypeOrmScadaSnapshotStore maintenance of a resource (persistence)', () => {
  let source: DataSource;
  const HOUR = 3_600_000;

  beforeEach(async () => {
    source = await createTestDataSource();
    await source.query(`INSERT INTO "resource" (id, name, type) VALUES (1, 'Laser', 'machine')`);
  });
  afterEach(() => closeTestDataSource(source));

  const addMaintenance = (endTime: Date | null) =>
    source.getRepository(ResourceMaintenance).save({
      resourceId: 1,
      startTime: new Date(Date.now() - 26 * HOUR),
      endTime,
      completedAt: null,
      reason: 'Belt',
    });
  const maintenanceMetrics = async () => {
    const [row] = await new TypeOrmScadaSnapshotStore(source.manager).resources([1]);
    const metrics = resourceMetrics(resourceInput({ row }), options());
    return {
      active: metrics.get('Maintenance/Active')?.value,
      inMaintenance: metrics.get('State/InMaintenance')?.value,
      status: metrics.get('State/Status')?.value,
    };
  };

  it.each([
    ['an expected end ahead', () => new Date(Date.now() + 2 * 24 * HOUR)],
    ['an expected end that has passed', () => new Date(Date.now() - HOUR)],
    ['no expected end', () => null],
  ])('reports a started, unfinished maintenance with %s until it is completed', async (_label, endTime) => {
    const maintenance = await addMaintenance(endTime());

    expect(await maintenanceMetrics()).toEqual({ active: true, inMaintenance: true, status: 'maintenance' });

    const completedAt = new Date();
    await source.getRepository(ResourceMaintenance).update(maintenance.id, { completedAt, endTime: completedAt });

    expect(await maintenanceMetrics()).toEqual({ active: false, inMaintenance: false, status: 'free' });
  });
});
