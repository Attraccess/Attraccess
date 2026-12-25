import { createTestDatabaseLocation, type TestDatabaseLocation } from '../test-utils/test-database';

/**
 * A private PostgreSQL database for a spec that boots the application (AppModule, a child process): `DATABASE_URL`
 * points at a fresh copy of the migrated template while the spec runs, and the database is dropped afterwards.
 */
export function createTestDatabaseEnv() {
  let creating: Promise<TestDatabaseLocation> | undefined;
  let previous: string | undefined;
  return {
    /** Creates the database and points DATABASE_URL (and DATABASE_TYPE) at it. */
    async setup(options: { empty?: boolean } = {}): Promise<string> {
      previous = process.env.DATABASE_URL;
      creating = createTestDatabaseLocation(options);
      const database = await creating;
      process.env.DATABASE_URL = database.location;
      process.env.DATABASE_TYPE = 'postgres';
      return database.location;
    },
    async teardown(): Promise<void> {
      if (!creating) return;
      // A setup that timed out may still be creating it, reads DATABASE_URL to do so, and sets it afterwards.
      const database = await creating.catch(() => undefined);
      creating = undefined;
      if (previous === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = previous;
      await database?.remove();
    },
  };
}
