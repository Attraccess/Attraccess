import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
import { workspaceAliases } from '../../../../tools/vite/workspace-aliases';

export default defineConfig({
  resolve: {
    alias: [
      {
        find: '@attraccess/react-query-client',
        replacement: fileURLToPath(new URL('../../scripts/react-query-client.test-stub.ts', import.meta.url)),
      },
      // The rest from source, also what the backend imports: a spec compares the API calls with its routes.
      ...workspaceAliases(),
    ],
  },
  test: {
    testTimeout: 60_000,
    environment: 'jsdom',
    setupFiles: [fileURLToPath(new URL('../../scripts/css-escape.test-setup.ts', import.meta.url))],
    include: ['src/**/*.spec.{ts,tsx}'],
    coverage: {
      // Unit coverage feeds the project's crap-score target.
      enabled: true,
      provider: 'istanbul',
      reporter: ['json'],
      reportsDirectory: fileURLToPath(
        new URL('../../../../coverage/apps/plugins/printers/test-frontend', import.meta.url),
      ),
    },
  },
});
