const base = require('./jest.config.ts');

module.exports = {
  ...base,
  // Only the unit suite writes the coverage the crap-score target reads.
  collectCoverage: false,
  displayName: 'api-browser',
  setupFiles: ['<rootDir>/src/test/desktop-real-api.test-fixture.ts'],
  testMatch: ['<rootDir>/src/e2e/**/*.browser.spec.ts'],
  testTimeout: 120_000,
  // Browser specs sign in through SAML for real, so passport-saml is not replaced by the unit-test stand-in.
  moduleNameMapper: Object.fromEntries(
    Object.entries(base.moduleNameMapper as Record<string, string>).filter(([name]) => !name.includes('passport-saml')),
  ),
};
