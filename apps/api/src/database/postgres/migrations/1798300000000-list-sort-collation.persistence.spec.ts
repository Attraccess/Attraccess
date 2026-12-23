import { DataSource } from 'typeorm';
import {
  closeTestDataSource,
  createTestDatabaseLocation,
  type TestDatabaseLocation,
} from '../../../test-utils/test-database';
import { LIST_SORT_COLLATION } from '../../list-sort-collation';
import { createDataSource, postgresConnectionOptions } from '../postgres-connection';
import { ListSortCollation1798300000000 } from './1798300000000-list-sort-collation';

describe('list sort collation migration', () => {
  let database: TestDatabaseLocation;
  let source: DataSource;

  beforeAll(async () => {
    database = await createTestDatabaseLocation({ empty: true });
    // A schema other than public: the collation has to be found through the search_path.
    source = createDataSource(
      postgresConnectionOptions({ url: database.location, ssl: 'off', poolMax: 2, schema: 'Workshop' }),
    );
    await source.initialize();
    await source.query('CREATE SCHEMA "Workshop"');
  }, 60_000);

  afterAll(async () => {
    await closeTestDataSource(source);
    await database.remove();
  });

  const collationSchemas = async () =>
    (
      await source.query(
        'SELECT n.nspname AS schema FROM pg_collation c JOIN pg_namespace n ON n.oid = c.collnamespace WHERE c.collname = $1',
        [LIST_SORT_COLLATION],
      )
    ).map((row: { schema: string }) => row.schema);

  it('creates the collation in the connection schema and drops it again', async () => {
    const migration = new ListSortCollation1798300000000();
    const runner = source.createQueryRunner();
    try {
      await migration.up(runner);
      expect(await collationSchemas()).toEqual(['Workshop']);
      const sorted = await source.query(
        `SELECT name FROM unnest(ARRAY['Zoe', 'Übel', 'udo', 'Arzt', 'Ärger', 'anna']) AS name
          ORDER BY name COLLATE "${LIST_SORT_COLLATION}"`,
      );
      expect(sorted.map((row: { name: string }) => row.name)).toEqual(['anna', 'Ärger', 'Arzt', 'Übel', 'udo', 'Zoe']);
      const [{ equal }] = await source.query(`SELECT 'Änna' = 'anna' COLLATE "${LIST_SORT_COLLATION}" AS equal`);
      expect(equal).toBe(true);

      await migration.down(runner);
      expect(await collationSchemas()).toEqual([]);
    } finally {
      await runner.release();
    }
  });
});
