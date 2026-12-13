// Acceptance specs compose the plugin with real host services (see eslint.config.cjs: module
// boundaries are relaxed for apps/plugins/*/acceptance only). No coverage: the host code they load
// must not count towards the plugin's crap score.
module.exports = {
  displayName: 'plugin-shelly-acceptance',
  preset: '../../../jest.preset.js',
  testEnvironment: 'node',
  testMatch: ['<rootDir>/acceptance/**/*.spec.ts'],
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json', isolatedModules: true }],
  },
  moduleFileExtensions: ['ts', 'js'],
  moduleNameMapper: {
    // Same ESM-only mapping as the API's own jest config.
    '^lodash-es$': 'lodash',
    '^@attraccess/(.*)$': '<rootDir>/../../../libs/$1/src/index.ts',
  },
};
