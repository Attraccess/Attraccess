export default {
  displayName: 'slicer-sidecar',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  testTimeout: 60_000,
  testMatch: ['<rootDir>/src/**/*.spec.ts'],
  transform: {
    '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json', isolatedModules: true }],
  },
  moduleFileExtensions: ['ts', 'js', 'json'],
  moduleNameMapper: {
    '^@attraccess/slicer-contract$': '<rootDir>/../../libs/slicer-contract/src/index.ts',
    '^@attraccess/sidecar-transport$': '<rootDir>/../../libs/sidecar-transport/src/index.ts',
  },
  // Unit coverage feeds the project's crap-score target.
  collectCoverage: true,
  coverageReporters: ['json'],
  coverageDirectory: '../../coverage/apps/slicer-sidecar/test',
};
