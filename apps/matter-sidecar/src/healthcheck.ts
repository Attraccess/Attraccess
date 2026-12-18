import { probeLiveness } from './health-probe';

// Entry point of the container health check (`node healthcheck.js`): exit 0 when live, 1 otherwise.
probeLiveness().then(
  (live) => process.exit(live ? 0 : 1),
  () => process.exit(1),
);
