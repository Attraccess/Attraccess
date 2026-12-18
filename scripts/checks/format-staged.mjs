/* eslint-disable no-console -- CLI diagnostics are intentional. */
// Pre-commit step: format the staged content of every file Prettier understands and stage the result.
// It reads and writes the Git index, never a stash, so unstaged hunks stay where they are.
import { lstatSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { git, readBlobs } from '../lib/repo-files.mjs';

// Regular and executable files; symlinks (120000) and submodules (160000) have no content to format.
const formattableModes = new Set(['100644', '100755']);

/**
 * Parses `git diff --cached --raw -z --no-abbrev` output into `{ file, mode, oid }` entries for regular files.
 * Renames and copies carry two paths; the second one is where the staged content lives.
 */
export function parseRawDiff(output) {
  const fields = output.split('\0');
  const entries = [];
  let index = 0;
  while (fields[index]) {
    const [, mode, , oid, status] = fields[index].split(' ');
    const pathCount = /^[RC]/.test(status) ? 2 : 1;
    const file = fields[index + pathCount];
    index += pathCount + 1;
    if (formattableModes.has(mode)) entries.push({ file, mode, oid });
  }
  return entries;
}

/** An absolute form of `file` (relative to `base`) whose existing directories have symlinks resolved. */
export function canonicalPath(file, base) {
  const absolute = path.resolve(base, file);
  try {
    return path.join(realpathSync(path.dirname(absolute)), path.basename(absolute));
  } catch {
    return absolute;
  }
}

/**
 * True for `git commit <paths>` (`--only`): Git then commits a temporary index, which is neither the
 * repository's index nor its lock file (`git commit` and `git commit -a` use the lock file).
 */
export function isTemporaryIndex(indexFile, defaultIndex, topLevel) {
  if (!indexFile) return false;
  const used = canonicalPath(indexFile, topLevel);
  const normal = canonicalPath(defaultIndex, topLevel);
  return used !== normal && used !== `${normal}.lock`;
}

function withoutIndexFile(env) {
  const { GIT_INDEX_FILE: _ignored, ...rest } = env;
  return rest;
}

/** Keeps the entries Prettier would format: not ignored by `.gitignore`/`.prettierignore`, with a known parser. */
export async function formattableEntries(entries, topLevel, prettier) {
  const ignorePath = ['.gitignore', '.prettierignore'].map((name) => path.join(topLevel, name));
  const keep = [];
  for (const entry of entries) {
    const info = await prettier.getFileInfo(path.join(topLevel, entry.file), { ignorePath, resolveConfig: true });
    if (!info.ignored && info.inferredParser !== null) keep.push(entry);
  }
  return keep;
}

/** Formats `source` as the CLI would for `file` (config files and `.editorconfig`); a syntax error names the file. */
export async function formatSource(file, source, topLevel, prettier) {
  const filepath = path.join(topLevel, file);
  try {
    const config = (await prettier.resolveConfig(filepath, { editorconfig: true })) ?? {};
    return await prettier.format(source, { ...config, filepath });
  } catch (error) {
    throw new Error(`Prettier could not format ${file}: ${error.message}`, { cause: error });
  }
}

/** The staged files whose content changes when formatted, each with its old (`source`) and new content. */
export async function pendingChanges(entries, topLevel, prettier, gitOptions) {
  const files = await formattableEntries(entries, topLevel, prettier);
  const blobs = readBlobs(files, gitOptions);
  const changes = [];
  for (const entry of files) {
    const source = blobs.get(entry.file);
    const formatted = await formatSource(entry.file, source, topLevel, prettier);
    if (formatted !== source) changes.push({ ...entry, source, formatted });
  }
  return changes;
}

/** Writes each formatted content as a blob, in one `hash-object` call, and returns their object ids. */
export function writeBlobs(contents, gitOptions) {
  const directory = mkdtempSync(path.join(os.tmpdir(), 'format-staged-'));
  try {
    const files = contents.map((content, index) => {
      const file = path.join(directory, String(index));
      writeFileSync(file, content);
      return file;
    });
    const input = `${files.join('\n')}\n`;
    return git(['hash-object', '-w', '--no-filters', '--stdin-paths'], { ...gitOptions, input })
      .trim()
      .split('\n');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/** Stages the formatted content of every change under its original mode, in one `update-index` call. */
export function stageChanges(changes, gitOptions) {
  const oids = writeBlobs(
    changes.map((change) => change.formatted),
    gitOptions,
  );
  const input = changes.map((change, index) => `${change.mode} ${oids[index]}\t${change.file}\0`).join('');
  git(['update-index', '-z', '--index-info'], { ...gitOptions, input });
}

/** True when `file` is a regular file in the working copy, reached without a symlinked directory. */
export function isPlainWorktreeFile(file, topLevel) {
  const absolute = path.join(topLevel, file);
  try {
    return lstatSync(absolute).isFile() && canonicalPath(file, topLevel) === path.join(realpathSync(topLevel), file);
  } catch (error) {
    // Missing, or a parent directory became a file.
    if (error.code === 'ENOENT' || error.code === 'ENOTDIR') return false;
    throw error;
  }
}

/**
 * What a checkout writes for each of `files` from the index, with line-ending conversion and filters applied:
 * one `checkout-index` call into a temporary directory. A file it does not write is `null`.
 */
export function checkoutCopies(files, gitOptions) {
  if (files.length === 0) return [];
  const directory = mkdtempSync(path.join(os.tmpdir(), 'format-staged-checkout-'));
  try {
    const input = files.map((file) => `${file}\0`).join('');
    git(['checkout-index', '-f', '-z', '--stdin', `--prefix=${directory}${path.sep}`], { ...gitOptions, input });
    return files.map((file) => {
      try {
        return readFileSync(path.join(directory, file));
      } catch {
        return null;
      }
    });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

/**
 * The changes whose working copy holds exactly what a checkout of the staged content writes. Call it before
 * staging the formatted content. Raw bytes are compared, so a CRLF checkout matches, but a file with unstaged
 * edits (even ones a clean filter hides) does not.
 */
export function unchangedInWorktree(changes, topLevel, gitOptions) {
  const candidates = changes.filter((change) => isPlainWorktreeFile(change.file, topLevel));
  const expected = checkoutCopies(
    candidates.map((change) => change.file),
    gitOptions,
  );
  return candidates.filter(
    (change, index) =>
      expected[index] !== null && readFileSync(path.join(topLevel, change.file)).equals(expected[index]),
  );
}

/**
 * Writes the newly staged content of `changes` to their working copies, as a checkout writes it. Each file is
 * written in place, so its mode, links and owner stay. Returns the changes whose file could not be written.
 */
export function writeWorktree(changes, topLevel, gitOptions) {
  const contents = checkoutCopies(
    changes.map((change) => change.file),
    gitOptions,
  );
  const failed = new Set();
  changes.forEach((change, index) => {
    try {
      writeFileSync(path.join(topLevel, change.file), contents[index]);
    } catch {
      failed.add(change);
    }
  });
  return failed;
}

function reportUnformatted(changes) {
  console.error('These files are not formatted with Prettier:');
  for (const { file } of changes) console.error(`  ${file}`);
  console.error(
    '`git commit <paths>` only checks formatting. Run `pnpm format`, or stage the files and commit without paths.',
  );
}

/**
 * Formats the staged files of the repository at `cwd` and returns the exit code. `env` is the hook's
 * environment, including Git's `GIT_INDEX_FILE`.
 */
export async function formatStaged({ cwd = process.cwd(), env = process.env } = {}) {
  const topLevel = git(['rev-parse', '--show-toplevel'], { cwd, env }).trim();
  const gitOptions = { cwd: topLevel, env };
  // T: a symlink that became a regular file; the mode filter in parseRawDiff drops the other type changes.
  const output = git(['diff', '--cached', '--raw', '-z', '--no-abbrev', '--diff-filter=ACMRT'], gitOptions);
  const entries = parseRawDiff(output);
  if (entries.length === 0) return 0;
  const prettier = await import('prettier');
  const changes = await pendingChanges(entries, topLevel, prettier, gitOptions);
  if (changes.length === 0) return 0;
  const defaultIndex = git(['rev-parse', '--git-path', 'index'], { cwd: topLevel, env: withoutIndexFile(env) }).trim();
  if (isTemporaryIndex(env.GIT_INDEX_FILE, defaultIndex, topLevel)) {
    reportUnformatted(changes);
    return 1;
  }
  const unchanged = new Set(unchangedInWorktree(changes, topLevel, gitOptions));
  stageChanges(changes, gitOptions);
  const failed = writeWorktree([...unchanged], topLevel, gitOptions);
  console.log('Prettier formatted these staged files:');
  for (const change of changes) {
    const synced = unchanged.has(change) && !failed.has(change);
    const note = synced ? '' : ' (staged copy only; the working copy differs and was left as is)';
    console.log(`  ${change.file}${note}`);
  }
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await formatStaged();
  } catch (error) {
    console.error(`Formatting staged files failed: ${error.message}`);
    process.exitCode = 1;
  }
}
