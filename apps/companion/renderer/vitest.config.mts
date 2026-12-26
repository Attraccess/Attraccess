import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  test: {
    environment: 'jsdom',
    include: ['apps/companion/renderer/src/**/*.test.tsx'],
    // Rendering tests exceed Vitest's 5 s default on a loaded machine.
    testTimeout: 30_000,
    coverage: {
      // Unit coverage feeds the project's crap-score target.
      enabled: true,
      provider: 'istanbul',
      reporter: ['json'],
      reportsDirectory: fileURLToPath(new URL('../../../coverage/apps/companion/test-renderer', import.meta.url)),
    },
  },
});
