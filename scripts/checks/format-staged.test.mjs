import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { fixtureGitEnv } from '../test-utils/git-env.mjs';
import { canonicalPath, formatStaged, isTemporaryIndex, parseRawDiff } from './format-staged.mjs';

const script = fileURLToPath(new URL('./format-staged.mjs', import.meta.url));
const ugly = 'const greeting   =   "hello"\n';
const pretty = "const greeting = 'hello';\n";

function repository(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'format-staged-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  // Without the developer's global and system Git config (rename detection, hook templates, line endings).
  const env = { ...fixtureGitEnv(), GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...args) => execFileSync('git', args, { cwd: root, env, encoding: 'utf8' }).trim();
  const write = (file, content, mode) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content, mode === undefined ? undefined : { mode });
  };
  const read = (file) => readFileSync(path.join(root, file), 'utf8');
  git('init', '--quiet');
  git('config', 'user.name', 'Test');
  git('config', 'user.email', 'test@example.com');
  // Absolute, so linked worktrees (where .git is a file) find the hook too.
  git('config', 'core.hooksPath', path.join(root, '.git/hooks'));
  write('.prettierrc', '{ "singleQuote": true, "printWidth": 120 }\n');
  write('.prettierignore', '*.mjml\n');
  git('add', '.');
  git('commit', '--quiet', '-m', 'baseline');
  return { root, env, git, write, read };
}

// The real hook path: Git runs the script as pre-commit with its own GIT_INDEX_FILE.
function installHook({ root }) {
  writeFileSync(path.join(root, '.git/hooks/pre-commit'), `#!/bin/sh\nexec "${process.execPath}" "${script}"\n`, {
    mode: 0o755,
  });
}

function commit({ root, env }, ...args) {
  return spawnSync('git', ['commit', '--quiet', '-m', 'change', ...args], { cwd: root, env, encoding: 'utf8' });
}

async function run({ root, env }, extraEnv = {}) {
  const output = { log: [], error: [] };
  const original = { log: console.log, error: console.error };
  console.log = (line) => output.log.push(line);
  console.error = (line) => output.error.push(line);
  try {
    const code = await formatStaged({ cwd: root, env: { ...env, ...extraEnv } });
    return { code, ...output };
  } finally {
    Object.assign(console, original);
  }
}

test('parseRawDiff keeps regular files and uses the destination of renames and copies', () => {
  const zero = '0'.repeat(40);
  const oid = 'a'.repeat(40);
  const output = [
    `:000000 100644 ${zero} ${oid} A`,
    'added.ts',
    `:100644 100755 ${oid} ${oid} M`,
    'tool.sh',
    `:100644 100644 ${oid} ${oid} R087`,
    'old name.ts',
    'new name.ts',
    `:100644 100644 ${oid} ${oid} C100`,
    'source.ts',
    'copy.ts',
    `:000000 120000 ${zero} ${oid} A`,
    'link.ts',
    `:160000 160000 ${oid} ${oid} M`,
    'submodule',
    '',
  ].join('\0');
  assert.deepEqual(parseRawDiff(output), [
    { file: 'added.ts', mode: '100644', oid },
    { file: 'tool.sh', mode: '100755', oid },
    { file: 'new name.ts', mode: '100644', oid },
    { file: 'copy.ts', mode: '100644', oid },
  ]);
  assert.deepEqual(parseRawDiff(''), []);
});

test('isTemporaryIndex tells git commit <paths> apart from the index and its lock file', (t) => {
  const root = mkdtempSync(path.join(os.tmpdir(), 'format-staged-index-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(path.join(root, '.git'));
  const index = path.join(root, '.git/index');
  assert.equal(isTemporaryIndex(undefined, '.git/index', root), false);
  assert.equal(isTemporaryIndex(index, '.git/index', root), false);
  assert.equal(isTemporaryIndex('.git/index.lock', index, root), false);
  assert.equal(isTemporaryIndex(path.join(root, '.git/next-index-42.lock'), '.git/index', root), true);
  // A linked worktree keeps its index under the main repository's .git/worktrees/<name>.
  const linked = path.join(root, '.git/worktrees/feature/index');
  assert.equal(isTemporaryIndex(`${linked}.lock`, linked, path.join(root, 'feature')), false);
  assert.equal(canonicalPath('missing/dir/file', root), path.join(root, 'missing/dir/file'));
});

test('an unformatted file is staged formatted and its working copy follows', async (t) => {
  const repo = repository(t);
  repo.write('src/greeting.ts', ugly);
  repo.git('add', '.');
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.deepEqual(result.log, ['Prettier formatted these staged files:', '  src/greeting.ts']);
  assert.equal(repo.git('show', ':src/greeting.ts') + '\n', pretty);
  assert.equal(repo.read('src/greeting.ts'), pretty);
});

test('a partially staged file is formatted in the index and keeps its unstaged hunk', async (t) => {
  const repo = repository(t);
  repo.write('partial.ts', ugly);
  repo.git('add', '.');
  const unstaged = `${ugly}export const unstaged   = 1\n`;
  repo.write('partial.ts', unstaged);
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.match(result.log[1], /partial\.ts \(staged copy only/);
  assert.equal(repo.git('show', ':partial.ts') + '\n', pretty);
  assert.equal(repo.read('partial.ts'), unstaged);
});

test('files without a parser or on the skip list stay byte-identical', async (t) => {
  const repo = repository(t);
  const cpp = 'int  main( ){return 0;}\n';
  const mjml = '<mjml><mj-body>{{content}}</mj-body></mjml>\n';
  repo.write('firmware/main.cpp', cpp);
  repo.write('templates/layout.mjml', mjml);
  repo.git('add', '.');
  const result = await run(repo);
  assert.deepEqual(result, { code: 0, log: [], error: [] });
  assert.equal(repo.git('show', ':firmware/main.cpp') + '\n', cpp);
  assert.equal(repo.git('show', ':templates/layout.mjml') + '\n', mjml);
});

test('deleted files are ignored and renamed files are formatted at their new path', async (t) => {
  const repo = repository(t);
  repo.write('gone.ts', pretty);
  repo.write('before.ts', ugly);
  repo.git('add', '.');
  repo.git('commit', '--quiet', '-m', 'files');
  repo.git('rm', '--quiet', 'gone.ts');
  repo.git('mv', 'before.ts', 'after.ts');
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.deepEqual(result.log, ['Prettier formatted these staged files:', '  after.ts']);
  assert.equal(repo.git('show', ':after.ts') + '\n', pretty);
  assert.equal(repo.read('after.ts'), pretty);
});

test('an executable file keeps its mode and a symlink is skipped', async (t) => {
  const repo = repository(t);
  repo.write('tool.mjs', ugly, 0o755);
  symlinkSync('tool.mjs', path.join(repo.root, 'link.mjs'));
  repo.git('add', '.');
  const result = await run(repo);
  assert.deepEqual(result.log, ['Prettier formatted these staged files:', '  tool.mjs']);
  assert.match(repo.git('ls-files', '--stage', 'tool.mjs'), /^100755 /);
  assert.match(repo.git('ls-files', '--stage', 'link.mjs'), /^120000 /);
  assert.equal(statSync(path.join(repo.root, 'tool.mjs')).mode & 0o777, 0o755);
});

test('a temporary index (git commit <paths>) is only checked', async (t) => {
  const repo = repository(t);
  repo.write('unformatted.ts', ugly);
  repo.git('add', '.');
  const temporary = path.join(repo.root, '.git/next-index-1.lock');
  copyFileSync(path.join(repo.root, '.git/index'), temporary);
  const result = await run(repo, { GIT_INDEX_FILE: temporary });
  assert.equal(result.code, 1);
  assert.deepEqual(result.error.slice(0, 2), ['These files are not formatted with Prettier:', '  unformatted.ts']);
  assert.match(result.error[2], /Run `pnpm format`, or stage the files and commit without paths/);
  assert.equal(repo.git('show', ':unformatted.ts') + '\n', ugly);
  assert.equal(repo.read('unformatted.ts'), ugly);
});

test('the index lock file used by git commit -a counts as the normal index', async (t) => {
  const repo = repository(t);
  repo.write('locked.ts', ugly);
  repo.git('add', '.');
  const lock = path.join(repo.root, '.git/index.lock');
  copyFileSync(path.join(repo.root, '.git/index'), lock);
  t.after(() => rmSync(lock, { force: true }));
  const result = await run(repo, { GIT_INDEX_FILE: '.git/index.lock' });
  assert.equal(result.code, 0);
  const fromLock = execFileSync('git', ['show', ':locked.ts'], {
    cwd: repo.root,
    env: { ...repo.env, GIT_INDEX_FILE: lock },
    encoding: 'utf8',
  });
  assert.equal(fromLock, pretty);
});

test('a syntax error names the file', async (t) => {
  const repo = repository(t);
  repo.write('broken.ts', 'const = ;\n');
  repo.git('add', '.');
  await assert.rejects(run(repo), /Prettier could not format broken\.ts/);
});

test('git commit runs the hook: plain and -a commits are formatted', (t) => {
  const repo = repository(t);
  installHook(repo);
  repo.write('plain.ts', ugly);
  repo.git('add', '.');
  const plain = commit(repo);
  assert.equal(plain.status, 0, plain.stdout + plain.stderr);
  assert.equal(repo.git('show', 'HEAD:plain.ts') + '\n', pretty);
  assert.equal(repo.read('plain.ts'), pretty);
  repo.write('plain.ts', `${pretty}export const added   = 1\n`);
  const all = commit(repo, '-a');
  assert.equal(all.status, 0, all.stdout + all.stderr);
  assert.equal(repo.git('show', 'HEAD:plain.ts') + '\n', `${pretty}export const added = 1;\n`);
  assert.equal(repo.git('status', '--porcelain'), '');
});

test('git commit <paths> fails on an unformatted file and succeeds on a formatted one', (t) => {
  const repo = repository(t);
  installHook(repo);
  repo.write('ugly.ts', pretty);
  repo.write('pretty.ts', ugly);
  repo.git('add', '.');
  repo.git('commit', '--quiet', '--no-verify', '-m', 'tracked');
  repo.write('ugly.ts', ugly);
  repo.write('pretty.ts', pretty);
  const rejected = commit(repo, '--only', 'ugly.ts');
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /ugly\.ts[\s\S]*Run `pnpm format`, or stage the files and commit without paths/);
  assert.equal(repo.read('ugly.ts'), ugly);
  assert.equal(repo.git('show', 'HEAD:ugly.ts') + '\n', pretty);
  assert.equal(repo.git('diff', '--cached', '--name-only'), '');
  const accepted = commit(repo, '--only', 'pretty.ts');
  assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
  assert.equal(repo.git('show', 'HEAD:pretty.ts') + '\n', pretty);
});

test('the hook works from a linked worktree', (t) => {
  const repo = repository(t);
  installHook(repo);
  const linked = mkdtempSync(path.join(os.tmpdir(), 'format-staged-linked-'));
  t.after(() => rmSync(linked, { recursive: true, force: true }));
  rmSync(linked, { recursive: true });
  repo.git('worktree', 'add', '--quiet', '-b', 'linked', linked);
  writeFileSync(path.join(linked, 'linked.ts'), ugly);
  const env = repo.env;
  const gitHere = (...args) => execFileSync('git', args, { cwd: linked, env, encoding: 'utf8' }).trim();
  gitHere('add', 'linked.ts');
  const result = spawnSync('git', ['commit', '--quiet', '-m', 'linked'], { cwd: linked, env, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(gitHere('show', 'HEAD:linked.ts') + '\n', pretty);
  writeFileSync(path.join(linked, 'only.ts'), ugly);
  gitHere('add', 'only.ts');
  const only = spawnSync('git', ['commit', '--quiet', '-m', 'only', '--only', 'only.ts'], {
    cwd: linked,
    env,
    encoding: 'utf8',
  });
  assert.equal(only.status, 1, only.stdout + only.stderr);
  assert.match(only.stderr, /only\.ts[\s\S]*Run `pnpm format`/);
});

test('several files, odd names included, are staged in one batch', async (t) => {
  const repo = repository(t);
  const names = ['a, b.ts', 'with space.ts', '-dash.ts', 'ünïcode.ts'];
  for (const name of names) repo.write(name, ugly);
  repo.git('add', '--', ...names);
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.equal(result.log.length, names.length + 1);
  for (const name of names) {
    assert.equal(repo.git('show', `:${name}`) + '\n', pretty, name);
    assert.equal(repo.read(name), pretty, name);
  }
});

test('a CRLF working copy (core.autocrlf) is formatted and stays CRLF', async (t) => {
  const repo = repository(t);
  repo.git('config', 'core.autocrlf', 'true');
  repo.write('crlf.ts', ugly.replaceAll('\n', '\r\n'));
  repo.git('add', 'crlf.ts');
  const result = await run(repo);
  assert.deepEqual(result.log, ['Prettier formatted these staged files:', '  crlf.ts']);
  assert.equal(repo.git('show', ':crlf.ts') + '\n', pretty);
  assert.equal(repo.read('crlf.ts'), pretty.replaceAll('\n', '\r\n'));
  assert.equal(repo.git('diff', '--name-only'), '');
});

test('.editorconfig settings apply as in the Prettier CLI', async (t) => {
  const repo = repository(t);
  repo.write('.editorconfig', 'root = true\n\n[*]\nindent_style = space\nindent_size = 4\n');
  repo.write('indent.ts', 'function f(){return 1}\n');
  repo.git('add', '.');
  await run(repo);
  assert.equal(repo.read('indent.ts'), 'function f() {\n    return 1;\n}\n');
});

test('a staged file deleted from the working copy is formatted in the index only', async (t) => {
  const repo = repository(t);
  repo.write('deleted.ts', ugly);
  repo.git('add', '.');
  repo.write('moved/file.ts', ugly);
  repo.git('add', '.');
  rmSync(path.join(repo.root, 'deleted.ts'));
  rmSync(path.join(repo.root, 'moved'), { recursive: true });
  repo.write('moved', 'now a file\n');
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.match(result.log.join('\n'), /deleted\.ts \(staged copy only/);
  assert.match(result.log.join('\n'), /moved\/file\.ts \(staged copy only/);
  assert.equal(repo.git('show', ':deleted.ts') + '\n', pretty);
  assert.equal(existsSync(path.join(repo.root, 'deleted.ts')), false);
});

test('the working copy is never written through a symlinked directory', async (t) => {
  const repo = repository(t);
  repo.write('dir/file.ts', ugly);
  repo.git('add', '.');
  const outside = mkdtempSync(path.join(os.tmpdir(), 'format-staged-outside-'));
  t.after(() => rmSync(outside, { recursive: true, force: true }));
  writeFileSync(path.join(outside, 'file.ts'), ugly);
  rmSync(path.join(repo.root, 'dir'), { recursive: true });
  symlinkSync(outside, path.join(repo.root, 'dir'));
  const result = await run(repo);
  assert.match(result.log[1], /dir\/file\.ts \(staged copy only/);
  assert.equal(repo.git('show', ':dir/file.ts') + '\n', pretty);
  assert.equal(readFileSync(path.join(outside, 'file.ts'), 'utf8'), ugly);
});

test('a symlink replaced by a regular file is formatted', async (t) => {
  const repo = repository(t);
  repo.write('target.ts', pretty);
  symlinkSync('target.ts', path.join(repo.root, 'typed.ts'));
  repo.git('add', '.');
  repo.git('commit', '--quiet', '-m', 'link');
  rmSync(path.join(repo.root, 'typed.ts'));
  repo.write('typed.ts', ugly);
  repo.git('add', 'typed.ts');
  const result = await run(repo);
  assert.deepEqual(result.log, ['Prettier formatted these staged files:', '  typed.ts']);
  assert.match(repo.git('ls-files', '--stage', 'typed.ts'), /^100644 /);
  assert.equal(repo.read('typed.ts'), pretty);
});

test('git commit -a from a symlinked path to the checkout is formatted', (t) => {
  const repo = repository(t);
  installHook(repo);
  repo.write('via-link.ts', pretty);
  repo.git('add', '.');
  repo.git('commit', '--quiet', '-m', 'tracked');
  repo.write('via-link.ts', ugly);
  const link = path.join(mkdtempSync(path.join(os.tmpdir(), 'format-staged-link-')), 'checkout');
  t.after(() => rmSync(path.dirname(link), { recursive: true, force: true }));
  symlinkSync(repo.root, link);
  // Git takes the working directory from PWD, so the hook sees the symlinked path.
  const result = spawnSync('git', ['commit', '--quiet', '-a', '-m', 'via link'], {
    cwd: link,
    env: { ...repo.env, PWD: link },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.equal(repo.git('show', 'HEAD:via-link.ts') + '\n', pretty);
});

test('git commit stops on a syntax error and names the file', (t) => {
  const repo = repository(t);
  installHook(repo);
  const head = repo.git('rev-parse', 'HEAD');
  repo.write('broken.ts', 'const = ;\n');
  repo.git('add', '.');
  const result = commit(repo);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /^Formatting staged files failed: Prettier could not format broken\.ts/);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
  assert.equal(repo.git('rev-parse', 'HEAD'), head);
});

test('unstaged edits a clean filter hides and an unstaged mode change are kept', async (t) => {
  const repo = repository(t);
  repo.git('config', 'filter.strip.clean', "sed '/SECRET/d'");
  repo.git('config', 'filter.strip.smudge', 'cat');
  repo.write('.gitattributes', 'filtered.js filter=strip\n');
  repo.write('filtered.js', ugly);
  repo.write('mode.ts', ugly);
  repo.git('add', '.');
  const hidden = `${ugly}// SECRET token\n`;
  repo.write('filtered.js', hidden);
  chmodSync(path.join(repo.root, 'mode.ts'), 0o755);
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.equal(repo.git('show', ':filtered.js') + '\n', pretty);
  assert.equal(repo.read('filtered.js'), hidden);
  assert.equal(repo.read('mode.ts'), pretty);
  assert.equal(statSync(path.join(repo.root, 'mode.ts')).mode & 0o777, 0o755);
});

test('a working copy that cannot be written is reported and the commit goes on', async (t) => {
  const repo = repository(t);
  repo.write('readonly.ts', ugly);
  repo.write('"quoted".ts', ugly);
  repo.git('add', '.');
  chmodSync(path.join(repo.root, 'readonly.ts'), 0o444);
  const result = await run(repo);
  assert.equal(result.code, 0);
  assert.match(result.log.join('\n'), /readonly\.ts \(staged copy only/);
  assert.equal(repo.git('show', ':readonly.ts') + '\n', pretty);
  assert.equal(repo.read('"quoted".ts'), pretty);
});
