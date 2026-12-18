/* eslint-disable no-console -- CLI diagnostics are intentional. */
// Pre-commit step: format the staged content of every file Prettier understands and stage the result.
// It reads and writes the Git index, never a stash, so unstaged hunks stay where they are.
import { lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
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

/** Stages the formatted content under the file's original mode. */
export function stageChange(change, gitOptions) {
  const oid = git(['hash-object', '-w', '--stdin'], { ...gitOptions, input: change.formatted }).trim();
  git(['update-index', '--cacheinfo', `${change.mode},${oid},${change.file}`], gitOptions);
}

/** Updates the working copy only when it held exactly the staged content, so unstaged edits are never lost. */
export function syncWorktree(change, topLevel) {
  const file = path.join(topLevel, change.file);
  try {
    if (!lstatSync(file).isFile() || !readFileSync(file).equals(Buffer.from(change.source))) return false;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
  writeFileSync(file, change.formatted);
  return true;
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
  const output = git(['diff', '--cached', '--raw', '-z', '--no-abbrev', '--diff-filter=ACMR'], gitOptions);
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
  console.log('Prettier formatted these staged files:');
  for (const change of changes) {
    stageChange(change, gitOptions);
    const note = syncWorktree(change, topLevel) ? '' : ' (staged copy only; the working copy has unstaged edits)';
    console.log(`  ${change.file}${note}`);
  }
  return 0;
}

if (import.meta.main) {
  try {
    process.exitCode = await formatStaged();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
