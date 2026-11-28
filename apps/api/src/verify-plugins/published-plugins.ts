/**
 * The parts of `main.verify-packed-plugins.ts` that need no host: which packages to check, and collecting the builds a
 * dist-tag points at. Kept apart so they can be tested without running the guard.
 */
import { parseArgs } from 'util';
import { downloadPublishedPackage, type NpmDist } from './npm-published-package';

export const USAGE =
  'usage: pnpm nx run api:verify-published-plugins --dist-tag=<latest|next> ' +
  '[--expect=<name>@<version>,…] (or pnpm nx run api:verify-packed-plugins for the packed tarballs)';

export type GuardSource =
  | { source: 'packed' }
  /** `expected`: the versions this run has just published on `distTag`, by package name. */
  | { source: 'npm'; distTag: string; expected: Map<string, string> };

/** `name@version` split at its last `@`, so a scoped name keeps its own. */
function parseExpected(list: string): Map<string, string> {
  const expected = new Map<string, string>();
  for (const item of list.split(',').filter(Boolean)) {
    const at = item.lastIndexOf('@');
    if (at <= 0 || at === item.length - 1) throw new Error(`--expect: "${item}" is not <name>@<version>. ${USAGE}`);
    expected.set(item.slice(0, at), item.slice(at + 1));
  }
  return expected;
}

/** Without arguments the packed tarballs are checked; `--source=npm` (set by the nx target) needs a dist-tag. */
export function guardSource(args: string[]): GuardSource {
  const { values } = parseArgs({
    args,
    options: { source: { type: 'string' }, 'dist-tag': { type: 'string' }, expect: { type: 'string' } },
  });
  const { source, 'dist-tag': distTag, expect } = values;
  if (source === undefined && distTag === undefined && expect === undefined) return { source: 'packed' };
  if (source === 'npm' && distTag) return { source: 'npm', distTag, expected: parseExpected(expect ?? '') };
  throw new Error(USAGE);
}

export type DownloadedPlugin = { project: string; name: string; version: string; dist: NpmDist; tarball: Buffer };

export type PublishedPlugins = {
  downloaded: DownloadedPlugin[];
  /** Packages or dist-tags npm does not have, with the reason. */
  skipped: string[];
  /** Packages that could not be downloaded; nothing about them was checked. */
  failures: string[];
};

/**
 * The build of each of `projects` that `distTag` points at on npm. A package this run published (in `expected`) must
 * be on npm under that version: it is waited for, and never skipped.
 */
export async function collectPublishedPlugins(
  projects: { project: string; name: string }[],
  distTag: string,
  expected: Map<string, string>,
  download: typeof downloadPublishedPackage = downloadPublishedPackage,
): Promise<PublishedPlugins> {
  const result: PublishedPlugins = { downloaded: [], skipped: [], failures: [] };
  for (const unknown of [...expected.keys()].filter((name) => !projects.some((project) => project.name === name)))
    result.failures.push(`${unknown}: was published, but is not an official plugin project`);
  for (const { project, name } of projects) {
    try {
      const found = await download(name, distTag, { expectedVersion: expected.get(name) });
      if ('missing' in found) result.skipped.push(`${name} (${found.missing})`);
      else result.downloaded.push({ project, name, ...found });
    } catch (error) {
      result.failures.push(`${name} (dist-tag ${distTag}): not downloaded: ${(error as Error).message}`);
    }
  }
  // A mistyped dist-tag would otherwise pass without checking anything.
  if (result.downloaded.length === 0 && result.failures.length === 0)
    throw new Error(`no official plugin has the dist-tag "${distTag}" on npm`);
  return result;
}
