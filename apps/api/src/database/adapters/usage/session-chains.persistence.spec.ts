import type { DataSource } from 'typeorm';
import { closeTestDataSource, createTestDataSource } from '../../../test-utils/test-database';
import { sessionChains } from './session-chains';

jest.setTimeout(120_000);

/** Records 30 → 12 → 20: a chain whose ids do not grow, as after an import or a restored backup. */
describe('sessionChains (persistence)', () => {
  let source: DataSource;

  beforeAll(async () => {
    source = await createTestDataSource();
    await source.query(`INSERT INTO "user" (id, username, email) VALUES (1, 'ada', 'ada@example.com')`);
    await source.query(`INSERT INTO "resource" (id, name, type) VALUES (1, 'Laser', 'machine')`);
    const part = (id: number, previous: number | null, hour: number, ended: boolean) =>
      source.query(
        `INSERT INTO "resource_usage"
           (id, "usageAction", "resourceId", "userId", "startTime", "previousUsageId", "endTime", "isFinalized")
         VALUES ($1, 'usage', 1, 1, $2, $3, $4, true)`,
        [id, `2026-01-01T0${hour}:00:00Z`, previous, ended ? `2026-01-01T0${hour + 1}:00:00Z` : null],
      );
    await part(30, null, 1, true);
    await part(12, 30, 2, true);
    await part(20, 12, 3, false);
    await part(5, null, 4, true);
  });
  afterAll(() => closeTestDataSource(source));

  it('takes the record that continues none as the first, whatever its id', async () => {
    const chains = await sessionChains(source.manager, [
      { id: 20, previousUsageId: 12 },
      { id: 12, previousUsageId: 30 },
      { id: 5, previousUsageId: null },
    ]);

    expect(chains.get(20)).toEqual({ firstId: 30, partIds: expect.arrayContaining([20, 12, 30]) });
    expect(chains.get(20)?.partIds).toHaveLength(3);
    expect(chains.get(12)).toEqual({ firstId: 30, partIds: expect.arrayContaining([12, 30]) });
    expect(chains.get(5)).toEqual({ firstId: 5, partIds: [5] });
  });
});
