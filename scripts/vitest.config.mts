import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  resolve: {
    // The workspace libraries exist only as path aliases (no node_modules entry).
    alias: [
      {
        find: /^@attraccess\/([^/]+)$/,
        replacement: fileURLToPath(new URL('../libs/$1/src/index.ts', import.meta.url)),
      },
    ],
  },
  test: {
    environment: 'node',
    include: ['scripts/**/*.spec.mts', 'examples/plugin-hello-world/*.spec.mts'],
    // These specs spawn real processes, which are slow on a loaded machine.
    testTimeout: 30_000,
    coverage: {
      // Unit coverage feeds the project's crap-score target.
      enabled: true,
      provider: 'istanbul',
      reporter: ['json'],
      reportsDirectory: fileURLToPath(new URL('../coverage/root/test/vitest', import.meta.url)),
    },
  },
});
