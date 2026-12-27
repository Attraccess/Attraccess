// Bundles the sidecar into dist/apps/slicer-sidecar. It has no runtime dependencies of its own.
import { build } from 'esbuild';
import { readFileSync, rmSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const project = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const root = resolve(project, '../..');
const outDir = resolve(root, 'dist/apps/slicer-sidecar');
const { version } = JSON.parse(readFileSync(resolve(project, 'package.json'), 'utf8'));

rmSync(outDir, { recursive: true, force: true });
await build({
  entryPoints: {
    main: resolve(project, 'src/main.ts'),
    healthcheck: resolve(project, 'src/healthcheck.ts'),
    // Run in the built image by CI: slices a small model with the built-in profiles.
    smoke: resolve(project, 'src/smoke.ts'),
  },
  bundle: true,
  platform: 'node',
  target: 'node24',
  format: 'cjs',
  outdir: outDir,
  tsconfig: resolve(project, 'tsconfig.app.json'),
  define: { __SIDECAR_VERSION__: JSON.stringify(process.env.SIDECAR_VERSION?.trim() || version) },
  logLevel: 'info',
});
