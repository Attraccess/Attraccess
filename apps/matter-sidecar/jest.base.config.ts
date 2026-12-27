// Shared by the unit, integration and built-bundle configs, which differ only in which specs they match.
export default {
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json', isolatedModules: true }],
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@attraccess/sidecar-transport$': '<rootDir>/../../libs/sidecar-transport/src/index.ts',
    '^@attraccess/matter-contract$': '<rootDir>/../../libs/matter-contract/src/index.ts',
    '^@attraccess/matter-contract/tls-identity$': '<rootDir>/../../libs/matter-contract/src/tls-identity.ts',
  },
};
