// Deterministic profile matching: an endpoint's server clusters, their attribute lists and feature maps, and its
// device types give every standard profile it matches, in catalogue precedence order. Vendor and product never take
// part: a device from an unknown vendor with the standard clusters gets the same profiles.
import {
  ATTRIBUTE,
  CLUSTER,
  DEVICE_TYPE,
  NODE_LEVEL_GROUPS,
  PROFILE_CATALOGUE,
  featureNames,
  type AttributeSource,
  type ClusterName,
  type PrimaryProfile,
  type ProfileDefinition,
  type Support,
  type ValueDefinition,
  type VariantDefinition,
} from '../../shared/profiles';

export type EndpointClusterInput = {
  clusterId: number;
  role: string;
  featureMap: number | null;
  attributeIds: readonly number[];
  acceptedCommandIds: readonly number[];
};
export type MatchInput = { clusters: readonly EndpointClusterInput[]; deviceTypeIds: readonly number[] };
export type ServerClusters = ReadonlyMap<ClusterName, EndpointClusterInput>;

/** A value of a matched profile: where it comes from and whether the device lists its attribute. */
export type MatchedValue = {
  definition: ValueDefinition;
  source: AttributeSource | null;
  clusterId: number | null;
  attributeId: number | null;
  /** The device lists the attribute, or lists no attributes at all, so nothing can be said. */
  listed: boolean;
};

export type ProfileMatch = {
  definition: ProfileDefinition;
  variant: VariantDefinition | null;
  support: Support;
  missing: string[];
  values: MatchedValue[];
  servers: ServerClusters;
};

const NAME_BY_ID = new Map<number, ClusterName>(
  (Object.entries(CLUSTER) as [ClusterName, number][]).map(([name, id]) => [id, name]),
);

/** The endpoint's server clusters by name. Clusters no profile knows are left out (they stay in Diagnostics). */
export function serverClusters(clusters: readonly EndpointClusterInput[]): Map<ClusterName, EndpointClusterInput> {
  const servers = new Map<ClusterName, EndpointClusterInput>();
  for (const cluster of clusters) {
    const name = NAME_BY_ID.get(cluster.clusterId);
    if (cluster.role === 'server' && name && !servers.has(name)) servers.set(name, cluster);
  }
  return servers;
}

export const attributeIdOf = (source: AttributeSource): number =>
  (ATTRIBUTE as Record<string, Record<string, number>>)[source.cluster][source.attribute];

const hasFeatures = (cluster: EndpointClusterInput, name: ClusterName, features: readonly string[]): boolean => {
  const set = featureNames(name, cluster.featureMap);
  return features.every((feature) => set.includes(feature));
};

function clustersMatch(definition: ProfileDefinition, servers: ServerClusters): boolean {
  const { required, anyOf } = definition.clusters;
  if (!required.every((name) => servers.has(name))) return false;
  if (anyOf.length > 0 && !anyOf.some((name) => servers.has(name))) return false;
  const needed = definition.requiredFeatures;
  if (!needed) return true;
  const cluster = servers.get(needed.cluster);
  return cluster !== undefined && hasFeatures(cluster, needed.cluster, needed.features);
}

/** The value as this endpoint offers it, or null when a feature of its cluster rules it out (a null map rules out nothing). */
function matchValue(definition: ValueDefinition, servers: ServerClusters): MatchedValue | null {
  if (definition.sources.length === 0) {
    return { definition, source: null, clusterId: null, attributeId: null, listed: true };
  }
  const source = definition.sources.find((entry) => servers.has(entry.cluster));
  const cluster = source && servers.get(source.cluster);
  if (!source || !cluster) return null;
  if (definition.requiresFeatures && cluster.featureMap !== null) {
    if (!hasFeatures(cluster, source.cluster, definition.requiresFeatures)) return null;
  }
  const attributeId = attributeIdOf(source);
  const listed = cluster.attributeIds.length === 0 || cluster.attributeIds.includes(attributeId);
  return { definition, source, clusterId: cluster.clusterId, attributeId, listed };
}

/** A value the profile shows and needs a device attribute for. */
const isMainSourced = (value: ValueDefinition) =>
  value.sources.length > 0 && value.role !== 'constraint' && value.presence !== 'optional';

/**
 * Support from the listed attributes: unsupported when a required one is missing or none of the profile's values is
 * available at all, partial when an expected one is missing.
 */
function supportOf(definition: ProfileDefinition, values: readonly MatchedValue[]): Support {
  const absent = values.filter((value) => !value.listed);
  const needsSome = definition.values.some(isMainSourced);
  const hasSome = values.some((value) => value.listed && isMainSourced(value.definition));
  if ((needsSome && !hasSome) || absent.some((value) => value.definition.presence === 'required')) {
    return 'unsupported';
  }
  return absent.some((value) => value.definition.presence === 'expected') ? 'partial' : 'supported';
}

/**
 * Absent attributes, then features the profile's values need that the device does not have. Optional values are left
 * out: a battery that is not rechargeable or a lock without a door sensor lacks nothing.
 */
function missingOf(definition: ProfileDefinition, values: readonly MatchedValue[], servers: ServerClusters) {
  const attributes = values
    .filter((value) => !value.listed && value.source && value.definition.presence !== 'optional')
    .map((value) => `attribute:${value.source?.cluster}.${value.source?.attribute}`);
  const features = new Set<string>();
  for (const value of definition.values) {
    if (value.presence === 'optional') continue;
    const source = value.sources[0];
    const cluster = source ? servers.get(source.cluster) : undefined;
    if (!source || !cluster || !value.requiresFeatures || cluster.featureMap === null) continue;
    const have = featureNames(source.cluster, cluster.featureMap);
    for (const feature of value.requiresFeatures) {
      if (!have.includes(feature)) features.add(`feature:${source.cluster}.${feature}`);
    }
  }
  return [...attributes, ...[...features].sort()];
}

function matchOne(
  definition: ProfileDefinition,
  servers: ServerClusters,
  deviceTypeIds: readonly number[],
): ProfileMatch | null {
  if (!clustersMatch(definition, servers)) return null;
  if (definition.excludedDeviceTypes?.some((id) => deviceTypeIds.includes(id))) return null;
  // Boolean State means a leak, rain or frost only on the device type that says so.
  if (definition.requiredDeviceTypes && !definition.requiredDeviceTypes.some((id) => deviceTypeIds.includes(id))) {
    return null;
  }
  const values = definition.values
    .map((value) => matchValue(value, servers))
    .filter((value): value is MatchedValue => value !== null);
  const variant =
    definition.variants.find((entry) => entry.deviceTypes.some((id) => deviceTypeIds.includes(id))) ?? null;
  return {
    definition,
    variant,
    support: supportOf(definition, values),
    missing: missingOf(definition, values, servers),
    values,
    servers,
  };
}

/** Every profile the endpoint matches, in catalogue precedence order. */
export function matchProfiles(input: MatchInput): ProfileMatch[] {
  const servers = serverClusters(input.clusters);
  return PROFILE_CATALOGUE.map((definition) => matchOne(definition, servers, input.deviceTypeIds)).filter(
    (match): match is ProfileMatch => match !== null,
  );
}

/** Where the endpoint lists the device type the match's variant names: earlier is the endpoint's main purpose. */
const deviceTypeRank = (match: ProfileMatch, deviceTypeIds: readonly number[]): number => {
  const index = match.variant ? deviceTypeIds.findIndex((id) => match.variant?.deviceTypes.includes(id)) : -1;
  return index === -1 ? Number.MAX_SAFE_INTEGER : index;
};

/**
 * The endpoint's primary profile, for display: an Aggregator is a bridge and a Door Lock a lock (their behaviour from
 * before the catalogue); otherwise a profile of the first matched group that describes the endpoint rather than its
 * node. Inside that group the endpoint's device types decide (a Temperature Sensor with humidity is a temperature
 * sensor; the device type it lists first wins), then catalogue order.
 */
export function primaryProfile(input: MatchInput): PrimaryProfile {
  if (input.deviceTypeIds.includes(DEVICE_TYPE.aggregator)) return 'bridge_aggregator';
  if (serverClusters(input.clusters).has('doorLock')) return 'lock';
  const endpointLevel = matchProfiles(input).filter((match) => !NODE_LEVEL_GROUPS.includes(match.definition.group));
  if (endpointLevel.length === 0) return 'generic';
  const group = endpointLevel.filter((match) => match.definition.group === endpointLevel[0].definition.group);
  // A stable sort keeps catalogue order among matches of the same rank.
  const [first] = [...group].sort(
    (a, b) => deviceTypeRank(a, input.deviceTypeIds) - deviceTypeRank(b, input.deviceTypeIds),
  );
  return first.definition.key as PrimaryProfile;
}
