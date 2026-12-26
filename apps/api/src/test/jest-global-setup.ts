import { randomBytes } from 'node:crypto';
import { removeStaleTestDatabases } from '../test-utils/test-database-cleanup';
import { currentTemplateName, RUN_VARIABLE } from '../test-utils/test-database-server';

/** Once per run, before the workers start: names the run and removes what earlier runs left behind. */
export default async function setUpTestRun(): Promise<void> {
  process.env[RUN_VARIABLE] = randomBytes(4).toString('hex');
  await removeStaleTestDatabases({ keep: [currentTemplateName()] });
}
