// Whether a nightly or release publishes the Matter sidecar image, and under which tags (ATT-1000).
//
// The image ships with the plugin: it is pushed only when the plugin publish plan publishes @attraccess/plugin-matter
// (sidecar changes make the plugin affected), and before the npm publish, so a published plugin never waits for its
// sidecar. Tags: the plugin's channel version, `sha-<sha7>` and the channel (`next` for nightlies, `latest` for
// releases). The image names sit next to the server image's: `<namespace>/matter-sidecar`.
//
//   node scripts/ci/matter-sidecar-image-tags.mjs <plan.json> [--ghcr=<owner/name>] [--dockerhub=<owner/name>]
//       [--sidecar=slicer]
//
// The slicer sidecar image goes the same way with @attraccess/plugin-printers.
//
// It reads the commit from GITHUB_SHA and writes `publish`, `version` and `tags` to GITHUB_OUTPUT when set.
import { appendFileSync, readFileSync } from 'node:fs';

export const PLUGIN_PACKAGE = '@attraccess/plugin-matter';
export const IMAGE = 'matter-sidecar';

export const SIDECARS = {
  matter: { plugin: PLUGIN_PACKAGE, image: IMAGE, label: 'Matter sidecar' },
  slicer: { plugin: '@attraccess/plugin-printers', image: 'slicer-sidecar', label: 'Slicer sidecar' },
};

/** `ghcr.io/attraccess/attraccess` style server image name → the sidecar's, in the same namespace. */
export function sidecarImageName(serverImage, registry = '', image = IMAGE) {
  const name = (serverImage ?? '').trim();
  if (!name) return null;
  const slash = name.lastIndexOf('/');
  const namespace = slash === -1 ? '' : name.slice(0, slash + 1);
  return `${registry}${namespace}${image}`;
}

/**
 * @param {{ channel: string, plan: { name: string, publish: boolean, version?: string }[] }} plan the dry-run plan
 * @param {{ sha: string, ghcr?: string, dockerhub?: string }} target
 */
export function sidecarImageTags(plan, { sha, ghcr, dockerhub, sidecar = SIDECARS.matter }) {
  const entry = plan.plan.find((p) => p.name === sidecar.plugin);
  if (!entry?.publish) return { publish: false, version: '', tags: [] };
  if (!entry.version) throw new Error(`The plan publishes ${sidecar.plugin} without a version.`);
  if (!/^[0-9a-f]{40}$/.test(sha ?? '')) throw new Error('GITHUB_SHA must be a full commit SHA.');
  const images = [
    sidecarImageName(ghcr, 'ghcr.io/', sidecar.image),
    sidecarImageName(dockerhub, '', sidecar.image),
  ].filter(Boolean);
  if (images.length === 0) throw new Error('No image name: set GHCR_IMAGE_NAME or DOCKERHUB_IMAGE_NAME.');
  const suffixes = [entry.version, `sha-${sha.slice(0, 7)}`, plan.channel];
  return {
    publish: true,
    version: entry.version,
    tags: images.flatMap((image) => suffixes.map((s) => `${image}:${s}`)),
  };
}

function main(argv) {
  const [file, ...rest] = argv;
  if (!file) throw new Error('usage: matter-sidecar-image-tags.mjs <plan.json> [--ghcr=<name>] [--dockerhub=<name>]');
  const option = (flag) => rest.find((a) => a.startsWith(`${flag}=`))?.slice(flag.length + 1) ?? '';
  const sidecar = SIDECARS[option('--sidecar') || 'matter'];
  if (!sidecar) throw new Error(`Unknown sidecar: ${option('--sidecar')}`);
  const result = sidecarImageTags(JSON.parse(readFileSync(file, 'utf8')), {
    sha: process.env.GITHUB_SHA,
    ghcr: option('--ghcr'),
    dockerhub: option('--dockerhub'),
    sidecar,
  });
  console.log(
    result.publish ? `${sidecar.label} image tags:\n  ${result.tags.join('\n  ')}` : `No ${sidecar.label} image.`,
  );
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `publish=${result.publish}\nversion=${result.version}\ntags<<EOF\n${result.tags.join('\n')}\nEOF\n`,
    );
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(1);
  }
}
