import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { sidecarImageName, sidecarImageTags } from './matter-sidecar-image-tags.mjs';

const SHA = 'abcdef0123456789abcdef0123456789abcdef01';
const plan = (channel, entries) => ({ channel, plan: entries });
const matter = (publish, version) => ({ name: '@attraccess/plugin-matter', publish, ...(version ? { version } : {}) });

test('the sidecar image lives next to the server image', () => {
  assert.equal(sidecarImageName('attraccess/attraccess', 'ghcr.io/'), 'ghcr.io/attraccess/matter-sidecar');
  assert.equal(sidecarImageName('attraccess/attraccess'), 'attraccess/matter-sidecar');
  assert.equal(sidecarImageName('solo'), 'matter-sidecar');
  assert.equal(sidecarImageName(''), null);
  assert.equal(sidecarImageName(undefined), null);
});

test('a nightly that publishes the plugin pushes version, sha and next to both registries', () => {
  const result = sidecarImageTags(plan('next', [matter(true, '0.5.4-nightly.12.1')]), {
    sha: SHA,
    ghcr: 'attraccess/attraccess',
    dockerhub: 'attraccess/attraccess',
  });
  assert.deepEqual(result, {
    publish: true,
    version: '0.5.4-nightly.12.1',
    tags: [
      'ghcr.io/attraccess/matter-sidecar:0.5.4-nightly.12.1',
      'ghcr.io/attraccess/matter-sidecar:sha-abcdef0',
      'ghcr.io/attraccess/matter-sidecar:next',
      'attraccess/matter-sidecar:0.5.4-nightly.12.1',
      'attraccess/matter-sidecar:sha-abcdef0',
      'attraccess/matter-sidecar:next',
    ],
  });
});

test('a release tags latest; a missing Docker Hub name pushes to GHCR only', () => {
  const result = sidecarImageTags(plan('latest', [matter(true, '0.5.4')]), { sha: SHA, ghcr: 'attraccess/attraccess' });
  assert.deepEqual(result.tags, [
    'ghcr.io/attraccess/matter-sidecar:0.5.4',
    'ghcr.io/attraccess/matter-sidecar:sha-abcdef0',
    'ghcr.io/attraccess/matter-sidecar:latest',
  ]);
});

test('no image when the plan skips or lacks the Matter plugin', () => {
  const none = { publish: false, version: '', tags: [] };
  assert.deepEqual(sidecarImageTags(plan('next', [matter(false)]), { sha: SHA, ghcr: 'a/b' }), none);
  assert.deepEqual(
    sidecarImageTags(plan('next', [{ name: '@attraccess/plugin-wago', publish: true, version: '1.0.0' }]), {
      sha: SHA,
      ghcr: 'a/b',
    }),
    none,
  );
});

test('refuses a publish it cannot tag', () => {
  assert.throws(() => sidecarImageTags(plan('next', [matter(true)]), { sha: SHA, ghcr: 'a/b' }), /without a version/);
  assert.throws(() => sidecarImageTags(plan('next', [matter(true, '1.0.0')]), { sha: 'main', ghcr: 'a/b' }), /SHA/);
  assert.throws(() => sidecarImageTags(plan('next', [matter(true, '1.0.0')]), { sha: SHA }), /No image name/);
});

test('the slicer image ships with the printers plugin, under its own name', async () => {
  const { sidecarImageTags, SIDECARS } = await import('./matter-sidecar-image-tags.mjs');
  const plan = { channel: 'next', plan: [{ name: '@attraccess/plugin-printers', publish: true, version: '1.2.3' }] };
  const sha = 'a'.repeat(40);
  const target = { sha, ghcr: 'attraccess/attraccess', sidecar: SIDECARS.slicer };
  assert.deepEqual(sidecarImageTags(plan, target).tags, [
    'ghcr.io/attraccess/slicer-sidecar:1.2.3',
    'ghcr.io/attraccess/slicer-sidecar:sha-aaaaaaa',
    'ghcr.io/attraccess/slicer-sidecar:next',
  ]);
  assert.equal(sidecarImageTags(plan, { ...target, sidecar: SIDECARS.matter }).publish, false);
});

test('the workflows get the tags of the sidecar they name', (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'sidecar-tags-'));
  t.after(() => rmSync(folder, { recursive: true }));
  const file = join(folder, 'plan.json');
  const output = join(folder, 'output');
  const printers = { name: '@attraccess/plugin-printers', publish: true, version: '1.2.3' };
  writeFileSync(file, JSON.stringify(plan('latest', [matter(false), printers])));
  const run = (...args) => {
    writeFileSync(output, '');
    const script = fileURLToPath(new URL('./matter-sidecar-image-tags.mjs', import.meta.url));
    const env = { ...process.env, GITHUB_SHA: SHA, GITHUB_OUTPUT: output };
    const { status, stdout, stderr } = spawnSync(process.execPath, [script, ...args], { env, encoding: 'utf8' });
    return { status, stdout, stderr, output: readFileSync(output, 'utf8') };
  };

  const slicer = run(file, '--ghcr=attraccess/attraccess', '--sidecar=slicer');
  assert.match(slicer.stdout, /^Slicer sidecar image tags:/);
  assert.equal(
    slicer.output,
    'publish=true\nversion=1.2.3\ntags<<EOF\n' +
      ['1.2.3', 'sha-abcdef0', 'latest'].map((tag) => `ghcr.io/attraccess/slicer-sidecar:${tag}\n`).join('') +
      'EOF\n',
  );
  assert.match(run(file, '--ghcr=attraccess/attraccess').output, /^publish=false\n/);

  for (const [args, reason] of [
    [[], /usage:/],
    [[file, '--sidecar=other'], /Unknown sidecar: other/],
  ]) {
    const refused = run(...args);
    assert.equal(refused.status, 1);
    assert.match(refused.stderr, reason);
    assert.equal(refused.output, '');
  }
});
