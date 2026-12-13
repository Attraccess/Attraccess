#!/usr/bin/env node
/* eslint-disable no-console -- CLI diagnostics are intentional. */
// The private repositories listed below are mounted as git submodules (CONTRIBUTING.md, "Private submodule"). This
// repository may hold only the pointers to them: one gitlink entry each, never files under the path. `update = none` keeps
// `git clone --recurse-submodules` and `git submodule update` from trying to fetch it for people without access.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The private submodules this repository may mount, each with its exact url. */
export const PRIVATE_SUBMODULES = [
  { path: 'apps/cesentry', url: 'https://github.com/Attraccess/cesentry.git' },
  { path: 'apps/license-server', url: 'https://github.com/Attraccess/attraccess-license-server.git' },
];
const HINT = 'See CONTRIBUTING.md, "Private submodule".';

// The whole index is listed, which is more than Node's default limit of 1 MiB.
const git = (args, cwd) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 128 * 1024 * 1024,
  });

function gitmodules(args, cwd) {
  try {
    return git(['config', '--file', '.gitmodules', ...args], cwd)
      .split('\n')
      .filter(Boolean);
  } catch {
    // `git config` exits 1 when the key (or the file) is missing.
    return [];
  }
}

const allowedPaths = PRIVATE_SUBMODULES.map((submodule) => submodule.path);
const isAllowedPath = (file) => allowedPaths.some((allowed) => file === allowed || file.startsWith(`${allowed}/`));

function checkSubmodule({ path: submodulePath, url }, cwd, problems) {
  const entries = git(['ls-files', '--stage', '-z', '--', submodulePath], cwd).split('\0').filter(Boolean);
  const gitlinks = entries.filter((entry) => entry.startsWith('160000 ') && entry.endsWith(`\t${submodulePath}`));
  if (entries.length === 0) {
    problems.push(`The submodule pointer ${submodulePath} (mode 160000) is missing from the index. ${HINT}`);
  } else if (entries.length !== 1 || gitlinks.length !== 1) {
    problems.push(
      `${submodulePath} must be exactly one submodule pointer (mode 160000); the index has ${entries.length} ` +
        `entr${entries.length === 1 ? 'y' : 'ies'} there:\n${entries.map((entry) => `  ${entry}`).join('\n')}\n` +
        `Remove the others with \`git rm -r --cached <path>\`. ${HINT}`,
    );
  }
  const value = (key) => gitmodules(['--get-all', `submodule.${submodulePath}.${key}`], cwd);
  const paths = value('path');
  if (paths.length !== 1 || paths[0] !== submodulePath)
    problems.push(`.gitmodules must declare [submodule "${submodulePath}"] with path = ${submodulePath}. ${HINT}`);
  const updates = value('update');
  if (updates.length !== 1 || updates[0] !== 'none')
    problems.push(
      `.gitmodules must keep update = none for ${submodulePath}, so clones without access skip it. ${HINT}`,
    );
  const urls = value('url');
  // Exact match: a different url would make maintainers fetch and run someone else's code.
  if (urls.length !== 1 || urls[0] !== url)
    problems.push(`.gitmodules must give ${submodulePath} exactly url = ${url}. ${HINT}`);
}

/** Returns the problems found in the index and in .gitmodules (empty when the pointers are intact). */
export function checkPrivateSubmodule(start = process.cwd()) {
  const cwd = git(['rev-parse', '--show-toplevel'], start).trim();
  const problems = [];
  for (const submodule of PRIVATE_SUBMODULES) checkSubmodule(submodule, cwd, problems);
  // CI clones this repository with --recurse-submodules, which would fetch any other submodule a PR declares.
  const otherGitlinks = git(['ls-files', '--stage', '-z'], cwd)
    .split('\0')
    .filter((entry) => entry.startsWith('160000 '))
    .map((entry) => entry.slice(entry.indexOf('\t') + 1))
    .filter((file) => !isAllowedPath(file));
  if (otherGitlinks.length)
    problems.push(
      `${allowedPaths.join(' and ')} must be the only submodules; the index also has:\n` +
        `${otherGitlinks.map((file) => `  ${file}`).join('\n')}\nRemove them with \`git rm --cached <path>\`. ${HINT}`,
    );
  const otherKeys = gitmodules(['--name-only', '--list'], cwd).filter(
    (key) => !allowedPaths.some((allowed) => key.startsWith(`submodule.${allowed}.`)),
  );
  if (otherKeys.length)
    problems.push(
      `.gitmodules may only declare ${allowedPaths.map((allowed) => `[submodule "${allowed}"]`).join(' and ')}; ` +
        `remove ${otherKeys.join(', ')}. ${HINT}`,
    );
  return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const problems = checkPrivateSubmodule();
  for (const problem of problems) console.error(problem);
  if (problems.length) process.exitCode = 1;
  else console.log(`${allowedPaths.join(' and ')} are submodule pointers with update = none.`);
}
