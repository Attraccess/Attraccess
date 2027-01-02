import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fixtureGitEnv } from '../test-utils/git-env.mjs';
import { INPUTS, fingerprint } from './firmware-fingerprint.mjs';

const nxRoot = path.dirname(createRequire(import.meta.url).resolve('nx/package.json'));
const { parse } = createRequire(path.join(nxRoot, 'package.json'))('yaml');
const workflow = (name) => parse(fs.readFileSync(`.github/workflows/${name}.yml`, 'utf8'));
const git = (cwd, ...args) => {
  const result = spawnSync('git', args, { cwd, env: fixtureGitEnv(), encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};
const temporary = (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'firmware-fingerprint-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
};

test('the fingerprint follows every file the firmware is made of, and nothing else', (t) => {
  const cwd = temporary(t);
  const write = (file, content) => {
    fs.mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    fs.writeFileSync(path.join(cwd, file), content);
    git(cwd, 'add', '-A');
    git(cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.invalid', 'commit', '-q', '-m', 'change');
  };
  git(cwd, 'init', '-q');
  const isFile = (input) => /\.\w+$/.test(input);
  for (const input of new Set([...INPUTS.build, ...INPUTS.test])) write(isFile(input) ? input : `${input}/a.txt`, '1');
  const week = '2026-W01';
  const now = () => ({ build: fingerprint('build', { cwd, week }), test: fingerprint('test', { cwd, week }) });

  let before = now();
  assert.notEqual(before.build, before.test);
  write('apps/api/src/main.ts', '1');
  assert.deepEqual(now(), before, 'a server change keeps both');

  for (const file of ['apps/attractap/firmware/src/new/file.cpp', ...INPUTS.build.filter(isFile)]) {
    write(file, '2');
    assert.notEqual(now().build, before.build, `${file} changes the build`);
    assert.notEqual(now().test, before.test, `${file} changes the tests`);
    before = now();
  }
  write('apps/attractap/nfc-emulator/a.txt', '2');
  assert.equal(now().build, before.build, 'the emulator is not part of the firmware');
  assert.notEqual(now().test, before.test, 'its host tests run with the firmware tests');

  assert.notEqual(fingerprint('build', { cwd, week: '2026-W02' }), before.build, 'every week starts over');
  assert.throws(() => fingerprint('other', { cwd, week }), /Unknown fingerprint "other"/);
  fs.rmSync(path.join(cwd, 'apps/attractap/firmware'), { recursive: true });
  write('unrelated', '1');
  assert.throws(() => fingerprint('build', { cwd, week }), /apps\/attractap\/firmware/, 'a missing input fails');
});

test('every fingerprinted path exists', () => {
  for (const input of new Set([...INPUTS.build, ...INPUTS.test])) assert.ok(fs.existsSync(input), input);
});

test('no firmware source, build file or host test reaches outside the fingerprinted folder', () => {
  const root = 'apps/attractap/firmware';
  const files = spawnSync('git', ['ls-files', '-z', root], { encoding: 'utf8' }).stdout.split('\0');
  const sources = files.filter((file) => /(\.(c|cc|cpp|h|hpp|S|cmake|csv|ya?ml)|CMakeLists\.txt|\.sh)$/.test(file));
  assert.ok(sources.length > 100, 'found the firmware sources');
  for (const file of sources) {
    // The installer writes the toolchain to the repository root; its own path is fingerprinted.
    if (file === `${root}/tools/setup-esp-idf.sh`) continue;
    const code = fs.readFileSync(file, 'utf8').replace(/^\s*(\/\/|#(?!\s*include)|\*).*$/gm, '');
    for (const [reference] of code.matchAll(/(?<![\w.])(?:\.\.\/)+[\w./-]*/g)) {
      const target = path.join(path.dirname(file), reference);
      assert.ok(`${target}/`.startsWith(`${root}/`), `${file} uses ${reference}: add it to INPUTS`);
    }
  }
});

test('only pull requests, the merge queue and main reuse firmware, and only main saves it', () => {
  const { jobs } = workflow('attractap-firmware');
  const steps = Object.entries(jobs).flatMap(([job, { steps }]) => steps.map((step) => ({ job, ...step })));
  const restores = steps.filter((step) => step.uses?.startsWith('actions/cache/restore@'));
  assert.deepEqual(
    restores.map(({ job }) => job),
    ['variants', 'test'],
  );
  for (const step of restores) {
    assert.equal(step.if, `contains(fromJSON('["pull_request", "merge_group", "push"]'), github.event_name)`);
    assert.equal(step.with['restore-keys'], undefined, 'only the exact sources count');
    assert.equal(step.with.key, '${{ steps.fingerprint.outputs.key }}');
  }
  const saves = steps.filter((step) => step.uses?.startsWith('actions/cache/save@'));
  assert.equal(saves.length, 2);
  for (const step of saves) {
    assert.match(step.if, /github\.event_name == 'push' && github\.ref == 'refs\/heads\/main'$/);
  }
  assert.ok(!steps.some((step) => step.uses?.startsWith('actions/cache@')), 'actions/cache would save on every branch');
  // The release and the nightly compile what they publish.
  for (const name of ['release', 'docker-nightly-latest', 'balena-manual']) {
    assert.ok(!Object.keys(workflow(name).on).some((event) => ['push', 'pull_request', 'merge_group'].includes(event)));
  }
  // Main builds and tests every new version, or there would be nothing to reuse.
  assert.equal(workflow('main-deliverables-cache').jobs.firmware.with, undefined);
});

test('a failed, cancelled or skipped firmware job still fails the caller', () => {
  const { jobs } = workflow('attractap-firmware');
  assert.deepEqual(jobs.result.needs, ['variants', 'build', 'unreleased', 'test']);
  assert.equal(jobs.result.if, 'always()');
  for (const job of ['build-variant', 'build']) assert.equal(jobs[job].if, "needs.variants.outputs.reused != 'true'");
  assert.equal(
    jobs.result.steps[0].env.BUILD,
    "${{ inputs.build && (needs.variants.outputs.reused == 'true' && needs.variants.result || needs.build.result) || 'not requested' }}",
  );
});

test('unreleased firmware cannot reach an image or a release', () => {
  const { jobs } = workflow('attractap-firmware');
  const upload = jobs.unreleased.steps.find(({ name }) => name === 'Upload unreleased firmware');
  assert.equal(upload.with.name, 'attractap-firmware-unreleased-${{ github.run_id }}');
  assert.equal(jobs.unreleased.if.includes('release'), false);
  const download = fs.readFileSync(
    new URL('../../.github/actions/download-attractap-firmware/action.yml', import.meta.url),
    'utf8',
  );
  assert.match(download, /name: attractap-firmware-\$\{\{ github\.run_id \}\}\n/);
  assert.doesNotMatch(download, /pattern:|unreleased/);
});

test('an incomplete cached firmware is built again', (t) => {
  const cwd = temporary(t);
  const step = workflow('attractap-firmware').jobs.variants.steps.find(({ id }) => id === 'reuse');
  const output = path.join(cwd, 'output');
  const reused = () => {
    fs.writeFileSync(output, '');
    const env = { ...process.env, GITHUB_OUTPUT: output, VARIANTS: '["a","b"]' };
    const result = spawnSync('bash', ['-e', '-c', step.run], { cwd, encoding: 'utf8', env });
    assert.equal(result.status, 0, result.stderr);
    return fs.readFileSync(output, 'utf8') === 'reused=true\n';
  };
  const directory = path.join(cwd, 'firmware_output');
  const firmware = (name) => ({ filename: `${name}.bin`, filenameOTA: `${name}_ota.bin`, elfFilename: `${name}.elf` });
  const manifest = (...names) =>
    fs.writeFileSync(path.join(directory, 'firmwares.json'), JSON.stringify({ firmwares: names.map(firmware) }));

  assert.equal(reused(), false, 'nothing restored');
  fs.mkdirSync(directory);
  for (const file of ['a', 'b'].flatMap((name) => Object.values(firmware(name)))) {
    fs.writeFileSync(path.join(directory, file), 'x');
  }
  assert.equal(reused(), false, 'no manifest');
  manifest('a');
  assert.equal(reused(), false, 'a variant is missing');
  manifest('a', 'b');
  assert.equal(reused(), true);
  fs.writeFileSync(path.join(directory, 'b_ota.bin'), '');
  assert.equal(reused(), false, 'an empty image');
  fs.rmSync(path.join(directory, 'b_ota.bin'));
  assert.equal(reused(), false, 'a missing image');
});
