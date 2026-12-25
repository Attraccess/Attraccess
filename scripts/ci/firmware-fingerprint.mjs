/* eslint-disable no-console -- prints a GitHub Actions output line. */
// Names the exact content the Attractap firmware is built from (`build`) or its host tests run on (`test`), so
// attractap-firmware.yml can reuse what main already built or tested from the same files:
//
//   node scripts/ci/firmware-fingerprint.mjs build >> "$GITHUB_OUTPUT"
//
// The fingerprint is made of Git's own hashes of the folders below, so a new file in them can never be forgotten.
// It needs no file contents: a sparse checkout is enough. Dependency-free, so it runs before `pnpm install`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';

// What builds and tests it: the toolchain setup, the commands and this file.
const TOOLING = [
  '.github/workflows/attractap-firmware.yml',
  '.github/actions/build-attractap-firmware',
  '.github/actions/esp-idf-toolchain',
  '.github/actions/setup',
  'scripts/ci/firmware-fingerprint.mjs',
];

export const INPUTS = {
  build: ['apps/attractap/firmware', ...TOOLING],
  test: ['apps/attractap/firmware', 'apps/attractap/nfc-emulator', ...TOOLING],
};

const run = (command, args, cwd) => execFileSync(command, args, { cwd, encoding: 'utf8' }).trim();

export function fingerprint(kind, { cwd, week } = {}) {
  const inputs = INPUTS[kind];
  if (!inputs) throw new Error(`Unknown fingerprint "${kind}"; expected one of ${Object.keys(INPUTS).join(', ')}`);
  // Git fails on a path that does not exist, so a moved folder cannot silently drop out of the fingerprint.
  const objects = inputs.map((path) => `${run('git', ['rev-parse', '--verify', `HEAD:${path}`], cwd)} ${path}`);
  const hash = createHash('sha256').update(objects.join('\n')).digest('hex').slice(0, 32);
  // The build downloads the current CA certificates and the runner image changes: start over every ISO week.
  return `attractap-firmware-${kind}-${week ?? run('date', ['-u', '+%G-W%V'])}-${hash}`;
}

if (import.meta.main) {
  try {
    console.log(`key=${fingerprint(process.argv[2])}`);
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
