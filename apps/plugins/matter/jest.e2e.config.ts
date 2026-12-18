export default {
  displayName: 'plugin-matter-e2e',
  preset: '../../../jest.preset.js',
  testEnvironment: 'node',
  modulePathIgnorePatterns: ['<rootDir>/package/'],
  testMatch: ['<rootDir>/acceptance/**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json', isolatedModules: true }],
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    // Same ESM-only mapping as the API's own jest config: the host's device services load it.
    '^lodash-es$': 'lodash',
    '^@attraccess/matter-contract/tls-identity$': '<rootDir>/../../../libs/matter-contract/src/tls-identity.ts',
    '^@attraccess/(.*)$': '<rootDir>/../../../libs/$1/src/index.ts',
  },
  testTimeout: 60000,
};
