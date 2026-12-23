import { minVersion, satisfies, validRange } from 'semver';
import { z } from 'zod';
import { WIRE_VERSION } from './constants';
import { SEMVER_PATTERN, isWellFormedVersion } from './headers';

/** One version, not a range. */
const singleVersion = z.string().max(64).regex(SEMVER_PATTERN);

/**
 * One Matter release is shared by the plugin and the sidecar. `plugin` and `sidecar` hold the repository versions and
 * are matched on their release line (see `sameRelease`); `matterJs` and the wire version are matched exactly.
 */
export const supportedCombinationSchema = z.strictObject({
  wireVersion: z.literal(WIRE_VERSION),
  /** A semver range. Release headers are compatibility information, not authentication. */
  attraccess: z.string().min(1).max(64),
  plugin: singleVersion,
  sidecar: singleVersion,
  matterJs: singleVersion,
});
export type SupportedCombination = z.infer<typeof supportedCombinationSchema>;

/**
 * The single authoritative list of supported release combinations.
 * Plugin `package.json` (`attraccess.host`) and `plugin.json` (`attraccessVersion.min`) are derived from the
 * first entry's `attraccess` range and must match it; a test enforces that.
 * Every Attraccess release outside the ranges, and every plugin or sidecar release line not listed here, is rejected.
 *
 * Plugin and sidecar versions are compared on `major.minor.patch` only, because publishing changes the prerelease
 * suffix: npm `latest` drops `-alpha.0` and nightlies append `-nightly.<run>.<attempt>`, while the sidecar is built
 * from the repository version. An incompatible plugin or sidecar change therefore needs a new patch (or higher)
 * number, never only a new prerelease suffix.
 *
 * `matterJs` is compared exactly. After an update of matter.js, plugin and sidecar builds from before and after it do
 * not work together, although their release numbers may be the same.
 */
export const COMPATIBILITY_TABLE: readonly SupportedCombination[] = [
  {
    wireVersion: WIRE_VERSION,
    attraccess: '^2.1.0-beta.0',
    plugin: '0.5.4-alpha.0',
    sidecar: '0.5.4-alpha.0',
    matterJs: '0.18.2',
  },
];

/** Minimum Attraccess version implied by the table's range (`^2.1.0-beta.0` -> `2.1.0-beta.0`). */
export function minimumAttraccessVersion(combination: SupportedCombination = COMPATIBILITY_TABLE[0]): string {
  const minimum = validRange(combination.attraccess) ? minVersion(combination.attraccess) : null;
  if (!minimum) throw new Error(`Unsupported Attraccess range in compatibility table: ${combination.attraccess}`);
  return minimum.version;
}

/**
 * `major.minor.patch` of a well-formed version (`SEMVER_PATTERN`, as in the release headers), without prerelease and
 * build metadata; undefined for anything else, including `v0.5.1` or padded strings.
 */
export function releaseLine(version: unknown): string | undefined {
  if (!isWellFormedVersion(version)) return undefined;
  const [, major, minor, patch] = SEMVER_PATTERN.exec(version) ?? [];
  return `${major}.${minor}.${patch}`;
}

/** True when both are well-formed versions with the same `major.minor.patch`. */
export function sameRelease(a: unknown, b: unknown): boolean {
  const line = releaseLine(a);
  return line !== undefined && line === releaseLine(b);
}

/** The combination the client side (the plugin) is released with, or undefined when its own release is not listed. */
export function combinationForPlugin(pluginVersion: string): SupportedCombination | undefined {
  return COMPATIBILITY_TABLE.find((entry) => sameRelease(entry.plugin, pluginVersion));
}

/** The sidecar release that `COMPATIBILITY_TABLE` pairs with a plugin release. */
export function expectedSidecarVersion(pluginVersion: string): string | undefined {
  return combinationForPlugin(pluginVersion)?.sidecar;
}

/** True when the table lists the host release for this plugin release. */
export function isHostSupported(pluginVersion: string, hostVersion: string): boolean {
  const entry = combinationForPlugin(pluginVersion);
  return entry !== undefined && satisfies(hostVersion, entry.attraccess, { includePrerelease: true });
}
