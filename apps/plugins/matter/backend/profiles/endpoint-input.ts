// Stored endpoint rows as profile matching input and capability context. Node detail (`profiles[]`) and the endpoint
// state read (`capabilities[]`) both build them here, so the two always agree for the same endpoint.
import type {
  MatterEndpoint,
  MatterEndpointCluster,
  MatterEndpointState,
  MatterNode,
  MatterNodeHealth,
} from '../devices/entities';
import { reachableFrom, type CapabilityContext } from './capabilities';
import type { MatchInput } from './matching';

/** Stored JSON, or null when it cannot be read. Stored rows never make a read throw. */
function parseJson(json: string | null | undefined): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

function numbersOf(json: string): number[] {
  const parsed = parseJson(json);
  return Array.isArray(parsed) ? parsed.filter((entry): entry is number => typeof entry === 'number') : [];
}

/** The device type IDs of a stored endpoint (`[{ deviceTypeId, revision }]`). */
export function deviceTypeIdsOf(endpoint: Pick<MatterEndpoint, 'deviceTypes'>): number[] {
  const parsed = parseJson(endpoint.deviceTypes);
  if (!Array.isArray(parsed)) return [];
  return parsed
    .map((entry) => (entry as { deviceTypeId?: unknown } | null)?.deviceTypeId)
    .filter((id): id is number => typeof id === 'number');
}

export function matchInputOf(
  endpoint: Pick<MatterEndpoint, 'deviceTypes'>,
  clusters: readonly MatterEndpointCluster[],
): MatchInput {
  return {
    clusters: clusters.map((cluster) => ({
      clusterId: cluster.clusterId,
      role: cluster.role,
      featureMap: cluster.featureMap,
      attributeIds: numbersOf(cluster.attributeIds),
      acceptedCommandIds: numbersOf(cluster.acceptedCommandIds),
    })),
    deviceTypeIds: deviceTypeIdsOf(endpoint),
  };
}

export function capabilityContextOf(
  node: Pick<MatterNode, 'vendorId' | 'productId' | 'lifecycleState'> | null,
  health: Pick<MatterNodeHealth, 'healthState' | 'healthSince'> | null,
  endpointReachable: boolean | null = null,
): CapabilityContext {
  return {
    vendorId: node?.vendorId ?? null,
    productId: node?.productId ?? null,
    lifecycleState: node?.lifecycleState ?? 'unclaimed',
    health: health ? { state: health.healthState, since: health.healthSince } : null,
    endpointReachable,
  };
}

/** A stored Reachable row as `true`/`false`; null when missing, never reported, or unreadable (as the state read). */
export function reachableOfRow(row: Pick<MatterEndpointState, 'reportedValue' | 'reportedAt'> | undefined) {
  if (!row || row.reportedAt === null) return null;
  return reachableFrom(parseJson(row.reportedValue));
}
