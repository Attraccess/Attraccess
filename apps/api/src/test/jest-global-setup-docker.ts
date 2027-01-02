import setUpTestRun from './jest-global-setup';

// eslint-disable-next-line @nx/enforce-module-boundaries -- Jest setup shared with other projects; nothing is bundled.
const setDockerContext: () => void = require('../../../../scripts/test-utils/jest-docker-context');

/** The global setup of the suites that also start containers: a Jest config takes only one. */
export default async function setUpContainerTestRun(): Promise<void> {
  setDockerContext();
  await setUpTestRun();
}
