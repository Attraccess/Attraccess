import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const sample = 'apps/plugins/wago/frontend/src/example.spec.tsx(1,1): error TS2322: Type mismatch.\n';
// The historical whitelisted commissioning-modal diagnostic; it must no longer be accepted.
const historicalBaseline =
  'apps/plugins/wago/frontend/src/CommissioningModal.test.tsx(108,88): error TS2769: No overload matches this call.\n' +
  '  The last overload gave the following error.\n' +
  "    Object literal may only specify known properties, and 'exact' does not exist in type 'ByRoleOptions'.\n";
const warning = 'WARN Issue while reading fixture .npmrc. Failed to replace env in config: ${NODE_AUTH_TOKEN}\n';

// Exercise the real wrapper against a local compiler fixture, with no package
// manager, repository config, credentials, or network involved.
async function runCompilerFixture({ stdout = sample, stderr = '', status = 1 } = {}) {
  const directory = await mkdtemp(join(tmpdir(), 'wago-typecheck-test-'));
  try {
    const script = join(directory, 'typecheck.mjs');
    await copyFile(new URL('./typecheck-frontend-tests.mjs', import.meta.url), script);
    const compilerDirectory = join(directory, 'node_modules/@typescript/native/bin');
    await mkdir(compilerDirectory, { recursive: true });
    await writeFile(
      join(compilerDirectory, '../package.json'),
      JSON.stringify({
        bin: { tsc: './bin/tsc' },
        exports: { './package.json': './package.json' },
      }),
    );
    await writeFile(
      join(compilerDirectory, 'tsc'),
      `
      require('node:assert/strict').deepEqual(process.argv.slice(2), [
        '--noEmit', '--pretty', 'false', '-p', 'apps/plugins/wago/frontend/tsconfig.tests.json',
      ]);
      process.stdout.write(process.env.FIXTURE_STDOUT);
      process.stderr.write(process.env.FIXTURE_STDERR);
      process.exitCode = Number(process.env.FIXTURE_STATUS);
    `,
    );
    // A package-manager invocation would contaminate otherwise valid output.
    await writeFile(
      join(directory, 'pnpm'),
      `#!${process.execPath}\n` +
        `process.stdout.write(process.env.FIXTURE_STDOUT);\n` +
        `process.stderr.write(${JSON.stringify(warning)});\nprocess.exitCode = 1;\n`,
      { mode: 0o700 },
    );
    const config = join(directory, '.npmrc');
    await writeFile(config, '//fixture.invalid/:_authToken=${NODE_AUTH_TOKEN}\n');
    return spawnSync(process.execPath, [script], {
      cwd: directory,
      encoding: 'utf8',
      // CRAP coverage loads an instrumenting hook into every child, so allow it time.
      timeout: 30_000,
      env: {
        ...(process.env.CRAP_NODE_MANIFEST
          ? {
              CRAP_NODE_MANIFEST: process.env.CRAP_NODE_MANIFEST,
              NODE_OPTIONS: process.env.NODE_OPTIONS,
            }
          : {}),
        PATH: directory,
        NPM_CONFIG_USERCONFIG: config,
        FIXTURE_STDOUT: stdout,
        FIXTURE_STDERR: stderr,
        FIXTURE_STATUS: String(status),
      },
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

test('rejects any TypeScript diagnostic without invoking the warning-producing package manager', async () => {
  const result = await runCompilerFixture();
  assert.equal(result.status, 1);
  assert.equal(result.stderr, sample);
});

test('no longer whitelists the historical commissioning-modal diagnostic', async () => {
  const stdout = historicalBaseline + sample;
  const result = await runCompilerFixture({ stdout });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, stdout);
});

test('does not whitelist package-manager warnings if they appear in compiler output', async () => {
  const result = await runCompilerFixture({ stderr: warning });
  assert.equal(result.status, 1);
  assert.equal(result.stderr, sample + warning);
});

test('accepts a successful compiler with no diagnostics', async () => {
  const result = await runCompilerFixture({ stdout: '', status: 0 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Raw frontend test tsc exit: 0; commissioning baseline accepted 0 known diagnostics/);
});

test('rejects compiler failure without diagnostics', async () => {
  const result = await runCompilerFixture({ stdout: '', status: 2 });
  assert.equal(result.status, 2);
});
