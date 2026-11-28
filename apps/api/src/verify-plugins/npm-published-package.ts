/**
 * Downloads the build of a package that a dist-tag of registry.npmjs.org points at, for the published-package mode of
 * `main.verify-packed-plugins.ts`. A package or dist-tag that is not on npm is an answer; a registry or network that
 * keeps failing is a `RegistryUnavailableError`, so it is never mistaken for a host that refuses a package.
 */
export const NPM_REGISTRY = 'https://registry.npmjs.org';

const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;
/** npm's CDN can serve a package document for a few minutes after a publish; wait up to 10 minutes for the new one. */
const CATCH_UP_ATTEMPTS = 30;
const CATCH_UP_WAIT_MS = 20_000;

export type NpmDist = { tarball: string; integrity?: string; shasum?: string };

export type PublishedPackage = { version: string; dist: NpmDist; tarball: Buffer } | { missing: string };

type Packument = {
  'dist-tags'?: Record<string, string>;
  versions?: Record<string, { dist: NpmDist }>;
};

export type Network = { fetch: typeof fetch; wait: (milliseconds: number) => Promise<unknown> };

const network: Network = {
  fetch: (input, init) => fetch(input, init),
  wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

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

/** The body of `url`, or null when the registry does not have it (404). Anything else that fails is tried again. */
async function download<T>(url: string, read: (body: Buffer) => T, { fetch, wait }: Network): Promise<T | null> {
  let failure: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    if (attempt > 1) await wait(attempt * 2_000);
    try {
      // Asks npm's CDN for its current copy, not one cached from before a publish.
      const response = await fetch(url, {
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { 'cache-control': 'no-cache' },
      });
      if (response.status === 404) return null;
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

/**
 * The document of `name` once its `distTag` names `expectedVersion`: a run that has just published that version waits
 * for npm to serve it, so it does not check the build it replaced.
 */
async function packumentServing(
  name: string,
  distTag: string,
  expectedVersion: string | undefined,
  using: Network,
): Promise<Packument | null> {
  for (let attempt = 1; ; attempt += 1) {
    const document = await download(`${NPM_REGISTRY}/${encodeURIComponent(name)}`, readPackument, using);
    const served = document?.['dist-tags']?.[distTag];
    if (!expectedVersion || served === expectedVersion) return document;
    if (attempt === CATCH_UP_ATTEMPTS)
      throw new RegistryUnavailableError(
        `npm still serves ${served ? `${name}@${served}` : `no ${name}`} as "${distTag}" after ` +
          `${(CATCH_UP_ATTEMPTS * CATCH_UP_WAIT_MS) / 60_000} minutes, but this run published ${expectedVersion}; ` +
          'run the check again once npm has caught up',
      );
    await using.wait(CATCH_UP_WAIT_MS);
  }
}

export async function downloadPublishedPackage(
  name: string,
  distTag: string,
  { expectedVersion, using = network }: { expectedVersion?: string; using?: Network } = {},
): Promise<PublishedPackage> {
  const document = await packumentServing(name, distTag, expectedVersion, using);
  if (!document) return { missing: 'the package is not on npm' };
  const version = document['dist-tags']?.[distTag];
  if (!version) return { missing: `npm has no "${distTag}" dist-tag for it` };
  const dist = document.versions?.[version]?.dist;
  if (!dist) throw new Error(`npm tags ${name}@${version} as "${distTag}" but does not list that version`);
  // The install verifies the bytes against npm's integrity data; they must also come from npm itself.
  if (!dist.tarball?.startsWith(`${NPM_REGISTRY}/`))
    throw new Error(`npm lists ${name}@${version} with a tarball outside ${NPM_REGISTRY}: ${dist.tarball}`);
  const tarball = await download(dist.tarball, (body) => body, using);
  // The registry lists the version, so a tarball it does not serve is its own failure.
  if (!tarball) throw new RegistryUnavailableError(`npm lists ${dist.tarball} but answers 404 for it`);
  return { version, dist, tarball };
}
