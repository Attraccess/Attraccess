const base = require('./jest.acceptance-base.config.cjs');
// The plugin's controllers under the API's own device services. No coverage: host code must not count towards the
// plugin's crap score.
module.exports = {
  ...base,
  displayName: 'devices',
  testMatch: ['<rootDir>/apps/plugins/wago/acceptance/devices/*.spec.ts'],
};
