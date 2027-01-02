import { fileURLToPath } from 'node:url';
/// <reference types='vitest' />
import { defineConfig } from 'vitest/config';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import dts from 'vite-plugin-dts';
import * as path from 'path';
import { copyAssets } from '../../tools/vite/copy-assets.plugin';

const sharedLibs = [
  'react',
  'react-dom',
  'react/jsx-runtime',
  'react-pluggable',
  'react-router-dom',
  '@heroui/react',
  '@heroui/styles',
  '@tanstack/react-query',
  '@attraccess/react-query-client',
  '@attraccess/plugins-frontend-ui',
  'lucide-react',
];

export default defineConfig({
  resolve: {
    tsconfigPaths: true,
  },
  root: __dirname,
  cacheDir: '../../node_modules/.vite/libs/plugins-frontend-ui',
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    copyAssets(['*.md', 'package.json']),
    dts({ entryRoot: 'src', tsconfigPath: path.join(__dirname, 'tsconfig.lib.json') }),
  ],
  // Uncomment this if you are using workers.
  // worker: {
  //  plugins: [ nxViteTsPaths() ],
  // },
  // Configuration for building your library.
  // See: https://vitejs.dev/guide/build.html#library-mode
  build: {
    outDir: '../../dist/libs/plugins-frontend-ui',
    emptyOutDir: true,
    reportCompressedSize: true,
    commonjsOptions: {
      transformMixedEsModules: true,
    },
    lib: {
      // Could also be a dictionary or array of multiple entry points.
      entry: 'src/index.ts',
      name: 'plugins-frontend-ui',
      fileName: 'index',
      // Change this to the formats you want to support.
      // Don't forget to update your package.json as well.
      formats: ['es'],
    },
    rolldownOptions: {
      // External packages that should not be bundled into your library.
      external: sharedLibs,
    },
  },
  test: {
    watch: false,
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.{test,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    // Rendering tests exceed Vitest's 5 s default on a loaded machine.
    testTimeout: 30_000,
    reporters: ['default'],
    coverage: {
      // Unit coverage feeds the project's crap-score target.
      enabled: true,
      provider: 'istanbul',
      reporter: ['json'],
      reportsDirectory: fileURLToPath(new URL('../../coverage/libs/plugins-frontend-ui/test', import.meta.url)),
    },
    passWithNoTests: true,
  },
});
