const config = require('./jest.config.ts');

module.exports = {
  ...config,
  // Only the unit suite writes the coverage the crap-score target reads.
  collectCoverage: false,
  displayName: 'api-alerting',
  globalSetup: '<rootDir>/../../scripts/test-utils/jest-docker-context.ts',
  testMatch: ['**/*.alerting.spec.ts'],
  // Each suite starts its own Prometheus and Grafana on a private network and random ports, and spends most of its
  // time waiting for rule evaluations, so several run side by side.
  maxWorkers: 4,
  testTimeout: 900000,
};
