/**
 * Downloads the build of a package that a dist-tag of registry.npmjs.org points at, for the published-package mode of
 * `main.verify-packed-plugins.ts`. A package or dist-tag that is not on npm is an answer; a registry or network that
 * keeps failing is a `RegistryUnavailableError`, so it is never mistaken for a host that refuses a package.
 */
export const NPM_REGISTRY = 'https://registry.npmjs.org';

const ATTEMPTS = 3;
const TIMEOUT_MS = 30_000;

export type NpmDist = { tarball: string; integrity?: string; shasum?: string };

export type PublishedPackage = { dist: NpmDist; tarball: Buffer } | { missing: string };

type Packument = {
  'dist-tags'?: Record<string, string>;
  versions?: Record<string, { dist: NpmDist }>;
};

type Network = { fetch: typeof fetch; wait: (milliseconds: number) => Promise<unknown> };

const network: Network = {
  fetch: (input, init) => fetch(input, init),
  wait: (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
};

export class RegistryUnavailableError extends Error {
  constructor(url: string, cause: unknown) {
    const error = cause as Error & { cause?: Error };
    const reason = [error.message, error.cause?.message].filter(Boolean).join(': ');
    super(
      `Could not download ${url} in ${ATTEMPTS} attempts: ${reason}. This is a network or npm registry problem; ` +
        'the host has not refused any package.',
    );
    this.name = 'RegistryUnavailableError';
  }
}

/** The body of `url`, or null when the registry does not have it (404). Anything else that fails is tried again. */
async function download(url: string, { fetch, wait }: Network): Promise<Buffer | null> {
  let failure: unknown;
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    if (attempt > 1) await wait(attempt * 2_000);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return Buffer.from(await response.arrayBuffer());
    } catch (error) {
      failure = error;
    }
  }
  throw new RegistryUnavailableError(url, failure);
}

export async function downloadPublishedPackage(
  name: string,
  distTag: string,
  using: Network = network,
): Promise<PublishedPackage> {
  const document = await download(`${NPM_REGISTRY}/${encodeURIComponent(name)}`, using);
  if (!document) return { missing: 'the package is not on npm' };
  const { 'dist-tags': tags, versions } = JSON.parse(document.toString('utf8')) as Packument;
  const version = tags?.[distTag];
  if (!version) return { missing: `npm has no "${distTag}" dist-tag for it` };
  const dist = versions?.[version]?.dist;
  if (!dist) throw new Error(`npm tags ${name}@${version} as "${distTag}" but does not list that version`);
  const tarball = await download(dist.tarball, using);
  // The registry lists the version, so a tarball it does not serve is its own failure.
  if (!tarball) throw new RegistryUnavailableError(dist.tarball, new Error('HTTP 404'));
  return { dist, tarball };
}
