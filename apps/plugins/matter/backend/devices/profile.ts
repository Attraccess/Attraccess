// Pure mapping from an endpoint's clusters to its capabilities, its primary profile and its state keys.
// Deterministic: the same clusters always give the same result, in a stable order. The profiles themselves are the
// standard profile catalogue (`shared/profiles`, matched in `backend/profiles`).
import {
  ATTRIBUTE,
  CLUSTER,
  PRIMARY_PROFILES,
  featureNames,
  type ClusterName,
  type PrimaryProfile,
} from '../../shared/profiles';
import { primaryProfile, type EndpointClusterInput } from '../profiles/matching';
import type { ClusterRole } from './entities';

/** The clusters the plugin names, by capability key. The same names prefix the state keys. */
export const CAPABILITY_CLUSTERS = CLUSTER;
export type CapabilityKey = ClusterName;

/** The values of an endpoint's stored primary profile. */
export const PROFILES = PRIMARY_PROFILES;
export type ProfileKey = PrimaryProfile;

export type ClusterInput = { clusterId: number; role: ClusterRole; featureMap: number | null };
export type DerivedCapability = {
  capability: CapabilityKey;
  sourceClusterId: number;
  details: { featureMap: number | null; features: string[] };
};

const CAPABILITY_BY_CLUSTER = new Map<number, CapabilityKey>(
  (Object.entries(CAPABILITY_CLUSTERS) as [CapabilityKey, number][]).map(([key, id]) => [id, key]),
);

/** Capabilities come from server clusters only. Unknown clusters produce none. Sorted by capability key. */
export function deriveCapabilities(clusters: readonly ClusterInput[]): DerivedCapability[] {
  const found = new Map<CapabilityKey, DerivedCapability>();
  for (const cluster of clusters) {
    if (cluster.role !== 'server') continue;
    const capability = CAPABILITY_BY_CLUSTER.get(cluster.clusterId);
    if (!capability || found.has(capability)) continue;
    found.set(capability, {
      capability,
      sourceClusterId: cluster.clusterId,
      details: { featureMap: cluster.featureMap, features: featureNames(capability, cluster.featureMap) },
    });
  }
  return [...found.values()].sort((a, b) => a.capability.localeCompare(b.capability));
}

/**
 * The primary profile: the first profile in catalogue precedence, after the Aggregator (a bridge) and the Door Lock
 * (a lock) rules. Exactly one per endpoint.
 */
export function deriveProfile(
  clusters: readonly (ClusterInput & Partial<Pick<EndpointClusterInput, 'attributeIds' | 'acceptedCommandIds'>>)[],
  deviceTypeIds: readonly number[] = [],
): ProfileKey {
  return primaryProfile({
    clusters: clusters.map((cluster) => ({
      ...cluster,
      attributeIds: cluster.attributeIds ?? [],
      acceptedCommandIds: cluster.acceptedCommandIds ?? [],
    })),
    deviceTypeIds,
  });
}

/** Attribute names per capability, by attribute ID. Other attributes get `attr<id>`. */
const ATTRIBUTE_NAMES = new Map<CapabilityKey, Map<number, string>>(
  (Object.entries(ATTRIBUTE) as [CapabilityKey, Record<string, number>][]).map(([capability, attributes]) => [
    capability,
    new Map(Object.entries(attributes).map(([name, id]) => [id, name])),
  ]),
);

/** `<capability>.<attribute>` for a cluster and attribute, or null when the cluster maps to no capability. */
export function stateKeyFor(clusterId: number, attributeId: number): string | null {
  const capability = CAPABILITY_BY_CLUSTER.get(clusterId);
  if (!capability) return null;
  return `${capability}.${ATTRIBUTE_NAMES.get(capability)?.get(attributeId) ?? `attr${attributeId}`}`;
}

/** The cluster behind a state key's capability, for validating requests against an endpoint. */
export function clusterOfCapability(capability: string): number | null {
  return (CAPABILITY_CLUSTERS as Record<string, number>)[capability] ?? null;
}
