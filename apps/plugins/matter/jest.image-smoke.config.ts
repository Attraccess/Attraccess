// Smoke tests of the Matter sidecar container image (ATT-1000): `pnpm nx run plugin-matter:smoke-image`. They need
// Docker and an image (MATTER_SIDECAR_IMAGE, default attraccess/matter-sidecar:local from
// `pnpm nx run matter-sidecar:docker-build`), so they run only in CI's image job, never in the unit or e2e runs.
import e2e from './jest.e2e.config.ts';

export default {
  ...e2e,
  displayName: 'plugin-matter-image-smoke',
  testMatch: ['<rootDir>/image-smoke/**/*.spec.ts'],
  testTimeout: 120_000,
  // One container at a time, so the steps of one scenario cannot race another's.
  maxWorkers: 1,
};
