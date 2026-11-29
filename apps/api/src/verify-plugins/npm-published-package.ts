/**
 * Downloads the build of a package that a dist-tag of registry.npmjs.org points at, for the published-package mode of
 * `main.verify-packed-plugins.ts`. A package or dist-tag that is not on npm is an answer; a registry or network that
 * keeps failing is a `RegistryUnavailableError`, so it is never mistaken for a host that refuses a package.
 */
export const NPM_REGISTRY = 'https://registry.npmjs.org';

const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;
/** npm's CDN can serve a package document from before a publish for a few minutes; asked again this often. */
const CATCH_UP_WAIT_MS = 20_000;

export type NpmDist = { tarball: string; integrity?: string; shasum?: string };

export type PublishedPackage = { version: string; dist: NpmDist; tarball: Buffer } | { missing: string };

type Packument = {
  'dist-tags'?: Record<string, string>;
  versions?: Record<string, { dist: NpmDist }>;
};

export type Network = { fetch: typeof fetch; wait: (milliseconds: number) => Promise<unknown>; now: () => number };

export const network: Network = {
  fetch: (input, init) => fetch(input, init),
  wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  now: () => Date.now(),
};

/**
 * A package this run has just published: npm must stop serving `replaced`, the version the dist-tag named before the
 * publish (null: the dist-tag did not exist), before the check reads it, or it would check the build it replaced. Any
 * other version will do: an overlapping run may have published a newer build instead. `deadline` (see `now`) is shared
 * by all packages of a run.
 */
export type CatchUp = { replaced: string | null; deadline: number };

/** npm or the network failed; the host has not been asked about the package. */
export class RegistryUnavailableError extends Error {
  constructor(reason: string) {
    super(`${reason}. This is a network or npm registry problem; the host has not refused any package.`);
    this.name = 'RegistryUnavailableError';
  }
}

const causeText = (cause: unknown) => {
  const error = cause as Error & { cause?: Error };
  return [error.message, error.cause?.message].filter(Boolean).join(': ');
};

/** The body of `url`. Anything that fails is tried again; only with `notFound` is a 404 an answer instead. */
async function download<T>(
  url: string,
  read: (body: Buffer) => T,
  { fetch, wait }: Network,
  notFound?: () => T,
): Promise<T> {
  let failure: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    if (attempt > 1) await wait(attempt * 2_000);
    try {
      // Asks npm's CDN for its current copy, not one cached from before a publish.
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'cache-control': 'no-cache' },
      });
      if (response.status === 404 && notFound) return notFound();
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      // A body that cannot be read (a proxy's error page, a cut-off response) is tried again too.
      return read(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      failure = error;
    }
  }
  throw new RegistryUnavailableError(`Could not download ${url} in ${ATTEMPTS} attempts: ${causeText(failure)}`);
}

const readPackument = (body: Buffer) => JSON.parse(body.toString('utf8')) as Packument;

/** The document of `name`; with `catchUp`, the first one whose `distTag` has moved past the replaced version. */
async function packumentServing(
  name: string,
  distTag: string,
  catchUp: CatchUp | undefined,
  using: Network,
): Promise<Packument | null> {
  for (;;) {
    const url = `${NPM_REGISTRY}/${encodeURIComponent(name)}`;
    const document = await download<Packument | null>(url, readPackument, using, () => null);
    const served = document?.['dist-tags']?.[distTag] ?? null;
    if (!catchUp || (served !== null && served !== catchUp.replaced)) return document;
    if (using.now() >= catchUp.deadline)
      throw new RegistryUnavailableError(
        `npm still serves ${served ? `${name}@${served}` : `no ${name}`} as "${distTag}", although this run ` +
          'published a new build; run the check again once npm has caught up',
      );
    await using.wait(CATCH_UP_WAIT_MS);
  }
}

export async function downloadPublishedPackage(
  name: string,
  distTag: string,
  { catchUp, using = network }: { catchUp?: CatchUp; using?: Network } = {},
): Promise<PublishedPackage> {
  const document = await packumentServing(name, distTag, catchUp, using);
  if (!document) return { missing: 'the package is not on npm' };
  const version = document['dist-tags']?.[distTag];
  if (!version) return { missing: `npm has no "${distTag}" dist-tag for it` };
  const dist = document.versions?.[version]?.dist;
  if (!dist) throw new Error(`npm tags ${name}@${version} as "${distTag}" but does not list that version`);
  // The install verifies the bytes against npm's integrity data; they must also come from npm itself.
  if (!dist.tarball?.startsWith(`${NPM_REGISTRY}/`))
    throw new Error(`npm lists ${name}@${version} with a tarball outside ${NPM_REGISTRY}: ${dist.tarball}`);
  // The registry lists the version, so a 404 is a CDN that has not caught up with the publish, not a missing package.
  const tarball = await download(dist.tarball, (body) => body, using);
  return { version, dist, tarball };
}
