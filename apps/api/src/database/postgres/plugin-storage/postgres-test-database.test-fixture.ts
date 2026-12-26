import {
  databaseUrl,
  quoteIdent,
  recordUse,
  testDatabaseName,
  withAdmin,
  testAdminUrl,
} from '../../../test-utils/test-database-server';

export interface TestPostgresDatabase {
  /** Connection URL of the new, empty database. */
  readonly url: string;
  /** Drops the database (terminating connections still open to it). */
  drop(): Promise<void>;
}

/**
 * Creates a uniquely named database on the test server (TEST_DATABASE_URL, see test-utils/test-database-server): empty, or a
 * copy of `template`. Never recreate it afterwards: that loses the time record the leftover cleanup reads.
 */
export async function createTestPostgresDatabase(
  label = 'plugin_storage',
  template?: string,
): Promise<TestPostgresDatabase> {
  const name = testDatabaseName(label.replace(/[^a-z0-9_]/gi, '_').toLowerCase(), 6);
  await withAdmin(async (client) => {
    await client.query(`CREATE DATABASE ${quoteIdent(name)}${template ? ` TEMPLATE ${quoteIdent(template)}` : ''}`);
    await recordUse(client, name);
  });
  return {
    url: databaseUrl(testAdminUrl(), name),
    drop: () =>
      withAdmin((client) =>
        client.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`).then(() => undefined),
      ),
  };
}
