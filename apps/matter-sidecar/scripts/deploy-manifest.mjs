// Writes the sidecar's production install manifest next to the bundle: dist/apps/matter-sidecar/package.json with
// exactly the pinned matter.js packages (the bundle keeps them external) and a pnpm-lock.yaml pruned from the
// workspace lockfile, so the container image installs the same versions and checksums the repository was tested with.
// The image build then runs `pnpm install --prod --frozen-lockfile` there (apps/matter-sidecar/Dockerfile).
import { createLockFile } from '@nx/js';
import { createProjectGraphAsync } from '@nx/devkit';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const outDir = resolve(root, 'dist/apps/matter-sidecar');
/** The packages the bundle loads at run time. */
export const RUNTIME_PACKAGES = ['@matter/main', '@matter/nodejs'];

const workspace = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'));
const sidecar = JSON.parse(readFileSync(resolve(root, 'apps/matter-sidecar/package.json'), 'utf8'));
const dependencies = Object.fromEntries(
  RUNTIME_PACKAGES.map((name) => {
    const version = workspace.dependencies?.[name];
    if (!version || !/^\d+\.\d+\.\d+$/.test(version)) {
      throw new Error(`${name} must be pinned to an exact version in the root package.json (found ${version}).`);
    }
    return [name, version];
  }),
);
const manifest = {
  name: sidecar.name,
  version: sidecar.version,
  private: true,
  description: sidecar.description,
  license: workspace.license,
  main: 'main.js',
  engines: workspace.engines,
  packageManager: workspace.packageManager,
  dependencies,
};
const graph = await createProjectGraphAsync({ exitOnError: true });
writeFileSync(resolve(outDir, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(resolve(outDir, 'pnpm-lock.yaml'), createLockFile(manifest, graph, 'pnpm'));
process.stdout.write(
  `matter-sidecar deploy manifest: ${Object.entries(dependencies)
    .map(([n, v]) => `${n}@${v}`)
    .join(', ')}\n`,
);
