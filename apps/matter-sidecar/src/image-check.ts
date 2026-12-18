import { COMPATIBILITY_TABLE, sameRelease } from '@attraccess/matter-contract';

/** What the sidecar image may contain at its root: the bundle, the health check and the production install. */
export const IMAGE_FILES = ['healthcheck.js', 'main.js', 'node_modules', 'package.json', 'pnpm-lock.yaml'];

export type ImageFacts = {
  sidecarVersion: string;
  /** The matter.js version the installed `@matter/main` reports. */
  matterJs: string;
  /** The entries at the image's application root. */
  files: string[];
  env: Record<string, string | undefined>;
};

/**
 * Checks a built sidecar image (run once during the image build, see the Dockerfile): the installed matter.js is exactly
 * the one `COMPATIBILITY_TABLE` pairs with this sidecar release, nothing but the bundle and its production install is
 * shipped, and no service token is baked in. Returns the problems; empty means the image is fine.
 */
export function imageProblems(facts: ImageFacts): string[] {
  const problems: string[] = [];
  const entry = COMPATIBILITY_TABLE.find((candidate) => sameRelease(candidate.sidecar, facts.sidecarVersion));
  if (!entry) {
    problems.push(`sidecar ${facts.sidecarVersion} is not listed in COMPATIBILITY_TABLE`);
  } else if (facts.matterJs !== entry.matterJs) {
    problems.push(
      `matter.js ${facts.matterJs} is installed, but COMPATIBILITY_TABLE pairs this sidecar with ${entry.matterJs}`,
    );
  }
  const unexpected = facts.files.filter((file) => !IMAGE_FILES.includes(file));
  if (unexpected.length > 0) problems.push(`unexpected files in the image: ${unexpected.sort().join(', ')}`);
  const tokens = Object.keys(facts.env).filter(
    (name) => name.startsWith('MATTER_SIDECAR_AUTH_TOKEN') && (facts.env[name] ?? '').trim() !== '',
  );
  if (tokens.length > 0) problems.push(`the image sets ${tokens.sort().join(', ')}; a token must never be baked in`);
  return problems;
}
