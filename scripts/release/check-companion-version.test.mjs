import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fixtureGitEnv } from '../test-utils/git-env.mjs';

const script = fileURLToPath(new URL('./check-companion-version.mjs', import.meta.url));
const lockfile = (version) => `packages:\n\n  electron@${version}:\n    resolution: {}\n\n  other@1.0.0:\n`;
const project = (targets) => JSON.stringify({ name: 'companion', targets });

/** Runs the check on a repository with one commit on top of `main` that writes `changes`. */
function check(changes) {
  const root = mkdtempSync(join(tmpdir(), 'companion-version-'));
  const git = (...args) => execFileSync('git', args, { cwd: root, env: fixtureGitEnv(), stdio: 'pipe' });
  const write = (files) => {
    for (const [path, content] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), content);
    }
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-qm', 'x');
  };
  try {
    git('init', '-qb', 'main');
    write({
      'apps/companion/package.json': '{"version":"1.0.0"}',
      'apps/companion/project.json': project({ bundle: 1, test: 1 }),
      'apps/companion/src/main.ts': 'a',
      'package.json': '{"devDependencies":{"electron":"^1"}}',
      'pnpm-lock.yaml': lockfile('1.0.0'),
    });
    git('checkout', '-qb', 'change');
    write(changes);
    return spawnSync(process.execPath, [script, 'main'], { cwd: root, env: fixtureGitEnv(), encoding: 'utf8' });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

test('a change to what ships needs a higher version', () => {
  for (const changes of [
    { 'apps/companion/src/main.ts': 'b' },
    { 'apps/companion/tools/installer.nsh': 'b' },
    { 'apps/companion/electron-builder.config.cjs': 'b' },
    { 'apps/companion/renderer/src/WizardApp.tsx': 'b' },
    { 'apps/companion/src/translations/en.json': '{}' },
    { 'apps/companion/src/assets/logo.svg': 'b' },
    { 'apps/companion/assets/icon.ico': 'b' },
    { 'apps/frontend/public/icon-512.png': 'b' },
    { 'apps/companion/project.json': project({ bundle: 2, test: 1 }) },
    { 'libs/companion-ws-client/src/index.ts': 'b' },
    { 'libs/ui/src/tokens.css': 'b' },
    { 'pnpm-lock.yaml': lockfile('1.0.1') },
    { 'pnpm-lock.yaml': `${lockfile('1.0.0')}  usb@3.3.1:\n    resolution: {}\n` },
  ]) {
    const [path] = Object.keys(changes);
    const failed = check(changes);
    assert.equal(failed.status, 1, path);
    assert.match(failed.stderr, /without increasing the version/, path);
    const bumped = check({ ...changes, 'apps/companion/package.json': '{"version":"1.0.1"}' });
    assert.equal(bumped.status, 0, `${path}: ${bumped.stderr}`);
  }
});

test('docs, tests, check-only configuration and unrelated dependencies need no new version', () => {
  const passed = check({
    'apps/companion/README.md': 'b',
    'apps/frontend/public/logo.png': 'b',
    'apps/companion/src/main.spec.ts': 'b',
    'apps/companion/renderer/src/WizardApp.test.tsx': 'b',
    'apps/companion/jest.config.ts': 'b',
    'apps/companion/tools/sign-release.mjs': 'b',
    'apps/companion/project.json': project({ bundle: 1, test: 2 }),
    'package.json': '{"devDependencies":{"electron":"^1","other":"2"}}',
    'pnpm-lock.yaml': `${lockfile('1.0.0')}  added@2.0.0:\n`,
  });
  assert.equal(passed.status, 0, passed.stderr);
  assert.match(passed.stdout, /No Companion source changes/);
});
