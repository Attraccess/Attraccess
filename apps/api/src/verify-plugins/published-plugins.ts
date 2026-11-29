/**
 * The parts of `main.verify-packed-plugins.ts` that need no host: which packages to check, and collecting the builds a
 * dist-tag points at. Kept apart so they can be tested without running the guard.
 */
import { parseArgs } from 'util';
import { downloadPublishedPackage, network, type NpmDist } from './npm-published-package';

export const USAGE =
  'usage: pnpm nx run api:verify-published-plugins --dist-tag=<latest|next> ' +
  '[--replaced=<name>@<version before the publish, empty if none>,…] ' +
  '(or pnpm nx run api:verify-packed-plugins for the packed tarballs)';

/** How long a run waits in all for npm to serve what it has just published. */
const CATCH_UP_MS = 10 * 60_000;

export type GuardSource =
  | { source: 'packed' }
  /** `replaced`: for each package this run has just published on `distTag`, the version it replaced (or null). */
  | { source: 'npm'; distTag: string; replaced: Map<string, string | null> };

/** `name@version` split at its last `@`, so a scoped name keeps its own; `name@` for a dist-tag that did not exist. */
function parseReplaced(list: string): Map<string, string | null> {
  const replaced = new Map<string, string | null>();
  for (const item of list.split(',').filter(Boolean)) {
    const at = item.lastIndexOf('@');
    if (at <= 0) throw new Error(`--replaced: "${item}" is not <name>@<version>. ${USAGE}`);
    replaced.set(item.slice(0, at), item.slice(at + 1) || null);
  }
  return replaced;
}

/** Without arguments the packed tarballs are checked; `--source=npm` (set by the nx target) needs a dist-tag. */
export function guardSource(args: string[]): GuardSource {
  let values: { source?: string; 'dist-tag'?: string; replaced?: string };
  try {
    ({ values } = parseArgs({
      args,
      options: { source: { type: 'string' }, 'dist-tag': { type: 'string' }, replaced: { type: 'string' } },
    }));
  } catch (error) {
    throw new Error(`${(error as Error).message}. ${USAGE}`, { cause: error });
  }
  const { source, 'dist-tag': distTag, replaced } = values;
  if (source === undefined && distTag === undefined && replaced === undefined) return { source: 'packed' };
  if (source === 'npm' && distTag) return { source: 'npm', distTag, replaced: parseReplaced(replaced ?? '') };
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
 * The build of each of `projects` that `distTag` points at on npm. For a package this run published (in `replaced`),
 * it waits until npm serves a new build, so it is never skipped; all packages share one deadline.
 */
export async function collectPublishedPlugins(
  projects: { project: string; name: string }[],
  distTag: string,
  replaced: Map<string, string | null>,
  download: typeof downloadPublishedPackage = downloadPublishedPackage,
  now: () => number = network.now,
): Promise<PublishedPlugins> {
  const result: PublishedPlugins = { downloaded: [], skipped: [], failures: [] };
  for (const unknown of [...replaced.keys()].filter((name) => !projects.some((project) => project.name === name)))
    result.failures.push(`${unknown}: was published, but is not an official plugin project`);
  const deadline = now() + CATCH_UP_MS;
  for (const { project, name } of projects) {
    try {
      const catchUp = replaced.has(name) ? { replaced: replaced.get(name) ?? null, deadline } : undefined;
      const found = await download(name, distTag, { catchUp });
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
