import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { TypeOrmScadaSnapshotStore } from './typeorm-scada-snapshot.store';

jest.setTimeout(120_000);

const at = (hour: number) => `2026-01-01T${String(hour).padStart(2, '0')}:00:00Z`;

/** A session split twice: records 11, 12 and 13, each with its own share of meter 1. */
describe('TypeOrmScadaSnapshotStore sessions split by a project switch (persistence)', () => {
  let source: DataSource;
  const store = () => new TypeOrmScadaSnapshotStore(source.manager);

  const part = (id: number, previous: number | null, start: number, end: number | null, projectId: number | null) =>
    source.query(
      `INSERT INTO "resource_usage"
         (id, "usageAction", "resourceId", "userId", "startTime", "sessionStartTime", "previousUsageId", "endTime",
          "isFinalized", "projectId", "endReason")
       VALUES ($1, 'usage', 1, 1, $2, $3, $4, $5, true, $6, $7)`,
      [
        id,
        at(start),
        previous === null ? null : at(8),
        previous,
        end === null ? null : at(end),
        projectId,
        // The record a switch closes has no end reason.
        id === 13 && end !== null ? 'user' : null,
      ],
    );

  const consumed = (usageId: number, billionths: string) =>
    source.query(
      `INSERT INTO "resource_metering_session"
         (id, "resourceId", "usageId", "meterId", "meterName", status, "creditsPerUnit", "consumedValue")
       VALUES (gen_random_uuid(), 1, $1, 1, 'Energy', 'completed', 0, $2)`,
      [usageId, billionths],
    );

  beforeAll(async () => {
    source = await createTestDataSource();
    await source.query(`INSERT INTO "user" (id, username, email) VALUES (1, 'ada', 'ada@example.com')`);
    await source.query(`INSERT INTO "resource" (id, name, type) VALUES (1, 'Laser', 'machine')`);
    await source.query(`INSERT INTO "project" (id, name) VALUES (1, 'Rocket'), (2, 'Boat')`);
    await source.query(`INSERT INTO "resource_meter" (id, "resourceId", name) VALUES (1, 1, 'Energy')`);
    await part(5, null, 1, 2, null);
    await part(11, null, 8, 9, 1);
    await part(12, 11, 9, 10, 2);
    await part(13, 12, 10, null, 1);
    await consumed(11, '1000000000');
    await consumed(12, '2000000000');
  });
  afterAll(() => closeTestDataSource(source));

  it('publishes a running session under its first id and start, and keeps the previous last session', async () => {
    const [row] = await store().resources([1]);

    expect(row.activeSessions).toEqual([
      expect.objectContaining({
        id: 11,
        usageId: 13,
        startTime: new Date(at(8)),
        projectName: 'Rocket',
        earlierConsumption: { 1: '3000000000' },
      }),
    ]);
    // The parts the switches closed did not end a session.
    expect(row.lastSession?.id).toBe(5);
  });

  it('ends it as one session, with the consumption of all parts', async () => {
    await source.query(`UPDATE "resource_usage" SET "endTime" = $1, "endReason" = 'user' WHERE id = 13`, [at(12)]);
    await consumed(13, '4000000000');

    const [row] = await store().resources([1]);

    expect(row.activeSessions).toEqual([]);
    expect(row.lastSession).toEqual({
      id: 11,
      userId: 1,
      startTime: new Date(at(8)),
      endTime: new Date(at(12)),
      projectId: 1,
      projectName: 'Rocket',
      endReason: 'user',
    });
    expect(row.lastSessionConsumption).toEqual({ 1: '7000000000' });
  });
});
