import { parseRecord } from '../../test-utils/test-database-server';
import { describePluginStorageContract } from './plugin-storage/plugin-storage-contract.conformance.test-fixture';
import { describePluginStorageRecords } from './plugin-storage/plugin-storage-records.conformance.test-fixture';
import { describePluginStorageLifecycle } from './plugin-storage/plugin-storage-lifecycle.conformance.test-fixture';
import { describePluginStorageTransactions } from './plugin-storage/plugin-storage-transactions.conformance.test-fixture';
import { postgresStorageFixture, removePostgresTemplate } from './plugin-storage/postgres-plugin-storage.test-fixture';

jest.setTimeout(120_000);

afterAll(removePostgresTemplate);

// The leftover cleanup ages a database, and names its spec, by the time record in its comment.
it('keeps the time record of a database cloned from the core template', async () => {
  const database = await postgresStorageFixture.create();
  try {
    const [row] = await database.committed(
      `SELECT shobj_description(oid, 'pg_database') AS comment FROM pg_database WHERE datname = current_database()`,
    );
    expect(parseRecord(row.comment as string | null)?.spec).toBe(
      'apps/api/src/database/conformance/postgres-plugin-storage.conformance.spec.ts',
    );
  } finally {
    await database.close();
  }
});

describePluginStorageContract(postgresStorageFixture);
describePluginStorageRecords(postgresStorageFixture);
describePluginStorageTransactions(postgresStorageFixture);
describePluginStorageLifecycle(postgresStorageFixture);
