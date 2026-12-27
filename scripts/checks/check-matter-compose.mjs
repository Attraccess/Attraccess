#!/usr/bin/env node
// Validates the sidecar wiring of every shipped manifest with `docker compose config`: the Coolify file and each Docker
// Compose example in the installation docs (English and German). The Matter sidecar (ATT-1000) is in all of them, the
// optional slicer sidecar in the Coolify file and the plain examples. The balena file is checked by
// check-balena-compose.mjs with balena's own parser. Needs Docker with the compose plugin.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  SHARED_WIRING_ENV,
  matterSidecarProblems,
  sharedWiringProblems,
  sidecarComposeExamples,
} from './matter-sidecar-manifests.mjs';
import {
  definesSlicer,
  NO_SLICER_ENV,
  SLICER_ENV,
  slicerProblems,
  withoutSlicerProblems,
} from './slicer-sidecar-manifests.mjs';

const DOCS = ['docs/en/installation/docker-compose.md', 'docs/de/installation/docker-compose.md'];

/**
 * `docker compose config` with no MATTER_* variable set and the slicer off, so a literal default would show; `extra`
 * sets variables on top (see SHARED_WIRING_ENV and SLICER_ENV).
 */
function render(file, cwd, extra = {}) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('MATTER_SIDECAR')));
  const json = execFileSync('docker', ['compose', '-f', file, 'config', '--format', 'json'], {
    cwd,
    env: { ...env, POSTGRES_PASSWORD: 'check', ...NO_SLICER_ENV, ...extra },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  return JSON.parse(json);
}

const failures = [];
/** `slicer`: the rules for the slicer sidecar, or null for a manifest that does not have it. */
const check = (label, file, cwd, slicer) => {
  const plain = render(file, cwd);
  const problems = [
    ...matterSidecarProblems(plain.services),
    ...sharedWiringProblems(render(file, cwd, SHARED_WIRING_ENV).services),
    ...withoutSlicerProblems(plain),
    ...(slicer ? slicerProblems(render(file, cwd, SLICER_ENV), slicer) : []),
  ];
  if (problems.length > 0) failures.push(`${label}:\n  ${problems.join('\n  ')}`);
  else console.log(`✓ ${label}`);
};

check('coolify.docker-compose.yml', 'coolify.docker-compose.yml', process.cwd(), {});
for (const doc of DOCS) {
  const examples = sidecarComposeExamples(readFileSync(doc, 'utf8'));
  if (examples.length < 2) failures.push(`${doc}: expected the plain and the reverse-proxy example with the sidecar`);
  if (!examples.some(definesSlicer)) failures.push(`${doc}: expected an example with the slicer sidecar`);
  examples.forEach((example, index) => {
    const dir = mkdtempSync(join(tmpdir(), 'matter-compose-'));
    try {
      writeFileSync(join(dir, 'docker-compose.yml'), example);
      writeFileSync(join(dir, '.env'), '');
      check(
        `${doc} example ${index + 1}`,
        'docker-compose.yml',
        dir,
        definesSlicer(example) ? { ownNetwork: true } : null,
      );
    } catch (error) {
      failures.push(`${doc} example ${index + 1}: docker compose config failed: ${error.stderr ?? error.message}`);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
}
if (failures.length > 0) {
  console.error(`✗ Sidecar manifests:\n${failures.join('\n')}`);
  process.exit(1);
}
