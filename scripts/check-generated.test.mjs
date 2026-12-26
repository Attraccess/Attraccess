import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fixtureGitEnv } from './test-utils/git-env.mjs';

const script = fileURLToPath(new URL('./check-generated.mjs', import.meta.url));

/** A repository with one group, "board", whose sources use every kind of glob. */
function fixture(t) {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'check-generated-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const env = fixtureGitEnv();
  const git = (...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { cwd, env, encoding: 'utf8' });
  const write = (file, content) => {
    mkdirSync(path.dirname(path.join(cwd, file)), { recursive: true });
    writeFileSync(path.join(cwd, file), content);
  };
  git('init', '--quiet');
  git('config', 'user.name', 'Fixture');
  git('config', 'user.email', 'fixture@example.com');
  write(
    'hw/generated-outputs.json',
    JSON.stringify({
      board: {
        sources: ['hw/*.{pcb,sch}', 'hw/lib/**/part?.txt', 'hw/models/**'],
        outputs: ['hw/out/**'],
        command: 'make board',
      },
    }),
  );
  for (const file of ['hw/a.pcb', 'hw/a.sch', 'hw/lib/part1.txt', 'hw/lib/x/y/part2.txt', 'hw/models/m/n.step'])
    write(file, 'first');
  write('hw/out/a.gbr', 'made');
  return { cwd, git, run, write };
}

test('a stamped group passes until one of its sources changes, whichever glob names it', (t) => {
  const { git, run, write } = fixture(t);
  assert.match(run('--stamp', 'board').stdout, /stamped board \(5 source files\) in hw\/generated-stamps\.json/);
  git('add', '.');
  assert.equal(run('--all').status, 0);
  assert.equal(run('--staged').status, 0);

  for (const file of ['hw/a.pcb', 'hw/a.sch', 'hw/lib/part1.txt', 'hw/lib/x/y/part2.txt', 'hw/models/m/n.step']) {
    write(file, 'second');
    assert.equal(run('--all').status, 0, `${file}: only staged changes count`);
    git('add', '.');
    const stale = run('--all');
    assert.equal(stale.status, 1, file);
    assert.match(stale.stderr, /board: its sources changed[\s\S]*Regenerate with: make board/);
    write(file, 'first');
    git('add', '.');
  }
  write('hw/deeper/b.pcb', 'not a source: * stays in its folder');
  write('hw/lib/part10.txt', 'not a source: ? is one character');
  git('add', '.');
  assert.equal(run('--all').status, 0);
});

test('--staged only looks at groups that the commit touches', (t) => {
  const { git, run, write } = fixture(t);
  git('add', '.');
  git('commit', '--quiet', '--no-verify', '-m', 'never stamped');
  write('README.md', 'something else');
  git('add', '.');
  assert.equal(run('--staged').status, 0);
  assert.equal(run('--all').status, 1);
  write('hw/out/a.gbr', 'edited by hand');
  git('add', '.');
  assert.equal(run('--staged').status, 1);
});

test('stamps are sorted and keep the other groups; an unknown group or option is refused', (t) => {
  const { cwd, run, write } = fixture(t);
  write('hw/generated-stamps.json', '{ "zebra": "1" }');
  assert.equal(run('--stamp', 'board').status, 0);
  const stamps = JSON.parse(readFileSync(path.join(cwd, 'hw/generated-stamps.json'), 'utf8'));
  assert.deepEqual(Object.keys(stamps), ['board', 'zebra']);
  assert.match(run('--stamp', 'nothing').stderr, /no group "nothing"/);
  for (const args of [[], ['--stamp'], ['--other']]) {
    const usage = run(...args);
    assert.equal(usage.status, 2);
    assert.match(usage.stderr, /^Usage:/);
  }
});
