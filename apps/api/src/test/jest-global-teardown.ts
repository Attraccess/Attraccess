import { removeRunDatabases } from '../test-utils/test-database-cleanup';
import { RUN_VARIABLE } from '../test-utils/test-database-server';

/** Once per run, after the workers ended: removes the test databases the run left behind. */
export default async function tearDownTestRun(): Promise<void> {
  const run = process.env[RUN_VARIABLE];
  if (run) await removeRunDatabases({ run });
}
