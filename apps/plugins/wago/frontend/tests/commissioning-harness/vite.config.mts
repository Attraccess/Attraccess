import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { workspaceAliases } from '../../../../../../tools/vite/workspace-aliases';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  envDir: false,
  plugins: [react(), tailwindcss()],
  resolve: { alias: workspaceAliases() },
  build: {
    outDir: resolve(
      process.env.WAGO_BROWSER_ARTIFACTS_ROOT ??
        fileURLToPath(new URL('../../../../../../output/playwright', import.meta.url)),
      'att-973-commissioning/harness',
    ),
    emptyOutDir: true,
  },
});
