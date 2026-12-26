import { Test } from '@nestjs/testing';
import { createTestDatabaseEnv } from '../test/test-database-env';
import { createTestDatabaseLocation } from './test-database';
import { databaseUrl, RUN_VARIABLE, testAdminUrl, withAdmin } from './test-database-server';
import { dropTestDatabases, testTypeOrmModule } from './typeorm-test-module.test-fixture';

jest.setTimeout(120_000);

/** The databases this worker has on the server, once a creation that nobody waited for is through as well. */
const own = async () => {
  // Creations queue for one lock, so this one ends after any that started before.
  await (await createTestDatabaseLocation({ empty: true })).remove();
  return withAdmin(async (admin) => {
    const mine = `att_t_${process.pid}_${process.env[RUN_VARIABLE]}_`;
    const { rows } = await admin.query('SELECT datname FROM pg_database WHERE starts_with(datname::text, $1)', [mine]);
    return rows.map((row) => row.datname);
  });
};

// As after a setup hook that timed out: Jest runs the teardown while the setup goes on.
describe('a teardown that overtakes the creation of its database', () => {
  let before: string[];
  beforeEach(async () => {
    before = await own();
  });

  it('drops the database of a test environment, and leaves DATABASE_URL as it was', async () => {
    const previous = process.env.DATABASE_URL;
    // The same server: without TEST_DATABASE_URL the creation goes to this one.
    const url = databaseUrl(testAdminUrl(), 'attraccess_of_the_checkout');
    process.env.DATABASE_URL = url;
    try {
      const env = createTestDatabaseEnv();
      const setup = env.setup({ empty: true });
      const teardown = env.teardown();
      // The creation still needs it to find the server.
      expect(process.env.DATABASE_URL).toBe(url);
      await Promise.all([setup, teardown]);

      expect(process.env.DATABASE_URL).toBe(url);
      expect(await own()).toEqual(before);
    } finally {
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
    }
  });

  it('drops the database of a module that failed to compile', async () => {
    const broken = {
      provide: 'broken',
      useFactory: () => {
        throw new Error('does not compile');
      },
    };
    const compiling = Test.createTestingModule({ imports: [testTypeOrmModule()], providers: [broken] }).compile();
    await expect(compiling).rejects.toThrow('does not compile');
    await dropTestDatabases();

    expect(await own()).toEqual(before);
  });
});
