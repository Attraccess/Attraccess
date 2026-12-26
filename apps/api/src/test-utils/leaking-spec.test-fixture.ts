import { Client } from 'pg';
import { createTestDatabaseLocation } from './test-database';

/** Not a spec of its own: `test-database-run.spec.ts` starts a Jest run with it. It leaks a database and a connection. */
it('passes, but leaves a database with an open connection behind', async () => {
  const { location } = await createTestDatabaseLocation({ empty: true });
  await new Client({ connectionString: location }).connect();
});
