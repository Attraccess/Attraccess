// Response shapes of the device REST API: protocol identity and editable metadata are separate objects.
import type {
  MatterEndpoint,
  MatterEndpointCapability,
  MatterEndpointCluster,
  MatterFabric,
  MatterNode,
  MatterNodeHealth,
} from './entities';
import { silenceWindowMs } from './health';
import { primaryProfileOf, type MatchedProfileView } from '../../shared/profiles';
import { matchedProfileView } from '../profiles/capabilities';
import { matchProfiles } from '../profiles/matching';

export function nodeView(node: MatterNode) {
  return {
    id: node.id,
    fabricRef: node.fabricRef,
    nodeId: node.nodeId,
    lifecycleState: node.lifecycleState,
    detachedReason: node.detachedReason,
    reachable: node.reachable,
    /** Read-only: reported by the sidecar. */
    identity: {
      vendorId: node.vendorId,
      productId: node.productId,
      vendorName: node.vendorName,
      productName: node.productName,
      serialNumber: node.serialNumber,
      uniqueId: node.uniqueId,
      hardwareVersion: node.hardwareVersion,
      softwareVersion: node.softwareVersion,
      softwareVersionString: node.softwareVersionString,
      attestation: { status: node.attestationStatus, checkedAt: node.attestationCheckedAt },
    },
    /** Editable by administrators; reconciliation never writes it. */
    metadata: { displayName: node.displayName, description: node.description, location: node.location },
    firstSeenAt: node.firstSeenAt,
    lastSeenAt: node.lastSeenAt,
    claimedAt: node.claimedAt,
    claimedBy: node.claimedBy,
    detachedAt: node.detachedAt,
    archivedAt: node.archivedAt,
    archivedBy: node.archivedBy,
    removedAt: node.removedAt,
    removedBy: node.removedBy,
    removalReason: node.removalReason,
    mergedInto: node.mergedInto,
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  };
}

export function endpointView(endpoint: MatterEndpoint) {
  return {
    id: endpoint.id,
    nodeRef: endpoint.nodeRef,
    endpointId: endpoint.endpointId,
    parentEndpointId: endpoint.parentEndpointId,
    deviceTypes: JSON.parse(endpoint.deviceTypes) as { deviceTypeId: number; revision: number }[],
    /** The primary profile, for display. A key stored before the profile catalogue reads as its catalogue key. */
    profile: primaryProfileOf(endpoint.profile),
    metadata: { displayName: endpoint.displayName, description: endpoint.description, location: endpoint.location },
    bridged: endpoint.bridged
      ? {
          uniqueId: endpoint.bridgedUniqueId,
          nodeLabel: endpoint.bridgedNodeLabel,
          vendorName: endpoint.bridgedVendorName,
          productName: endpoint.bridgedProductName,
          serialNumber: endpoint.bridgedSerialNumber,
          reachable: endpoint.bridgedReachable,
        }
      : null,
    firstSeenAt: endpoint.firstSeenAt,
    lastSeenAt: endpoint.lastSeenAt,
    removedAt: endpoint.removedAt,
    removalReason: endpoint.removalReason,
  };
}

export function clusterView(cluster: MatterEndpointCluster) {
  return {
    clusterId: cluster.clusterId,
    role: cluster.role,
    revision: cluster.revision,
    featureMap: cluster.featureMap,
    attributeIds: JSON.parse(cluster.attributeIds) as number[],
    acceptedCommandIds: JSON.parse(cluster.acceptedCommandIds) as number[],
  };
}

export function capabilityView(capability: MatterEndpointCapability) {
  return {
    capability: capability.capability,
    sourceClusterId: capability.sourceClusterId,
    details: JSON.parse(capability.details) as unknown,
  };
}

/** Every standard profile the endpoint matches, in catalogue precedence order. */
export function endpointProfiles(
  node: MatterNode,
  endpoint: MatterEndpoint,
  clusters: readonly MatterEndpointCluster[],
  health: MatterNodeHealth | null,
  endpointReachable: boolean | null = null,
): MatchedProfileView[] {
  const matches = matchProfiles({
    clusters: clusters.map(clusterView),
    deviceTypeIds: endpointView(endpoint).deviceTypes.map((type) => type.deviceTypeId),
  });
  const context = {
    vendorId: node.vendorId,
    productId: node.productId,
    lifecycleState: node.lifecycleState,
    health: health ? { state: health.healthState, since: health.healthSince } : null,
    endpointReachable,
  };
  return matches.map((match) => matchedProfileView(match, context));
}

export function nodeDetailView(
  detail: {
    node: MatterNode;
    fabric: MatterFabric | null;
    endpoints: {
      endpoint: MatterEndpoint;
      clusters: MatterEndpointCluster[];
      capabilities: MatterEndpointCapability[];
      /** A bridged endpoint's reported Reachable attribute, null when none was reported. */
      reachable?: boolean | null;
    }[];
  },
  health: MatterNodeHealth | null = null,
) {
  return {
    ...nodeView(detail.node),
    /** Every fabric the device is joined to, Attraccess's own included. Read-only: other ecosystems manage theirs. */
    administrators: parseAdministrators(detail.node.administrators),
    /** True when the node was commissioned although attestation failed (development override). */
    attestationOverridden: detail.node.attestationOverridden === true,
    fabric: detail.fabric && {
      id: detail.fabric.id,
      fabricId: detail.fabric.fabricId,
      status: detail.fabric.status,
      label: detail.fabric.label,
    },
    endpoints: detail.endpoints.map(({ endpoint, clusters, capabilities, reachable }) => ({
      ...endpointView(endpoint),
      clusters: clusters.map(clusterView),
      capabilities: capabilities.map(capabilityView).sort((a, b) => a.capability.localeCompare(b.capability)),
      /** Matched standard profiles in catalogue precedence; the first one that is not node-level is `profile`. */
      profiles: endpointProfiles(detail.node, endpoint, clusters, health, reachable ?? null),
    })),
  };
}

export type AdministratorView = {
  fabricIndex: number;
  vendorId: number | null;
  fabricLabel: string | null;
  isOwn: boolean;
};

export function parseAdministrators(json: string | null): AdministratorView[] {
  if (!json) return [];
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? (parsed as AdministratorView[]) : [];
  } catch {
    return [];
  }
}

/** A node's health for the device page and list. `null` facts mean the sidecar has not reported the node yet. */
export function healthView(row: MatterNodeHealth | null) {
  if (!row) {
    return {
      state: 'unknown' as const,
      since: null,
      reason: null,
      lastContactAt: null,
      connectionState: null,
      subscriptionActive: null,
      maxIntervalSec: null,
      intermittent: null,
      icd: null,
      silenceWindowMs: null,
      lastRecoveredAt: null,
      fault: null,
      recovering: null,
    };
  }
  const icd = parseJson(row.icd);
  return {
    state: row.healthState,
    since: row.healthSince,
    reason: row.healthReason,
    lastContactAt: row.lastContactAt,
    connectionState: row.connectionState,
    subscriptionActive: row.subscriptionActive,
    maxIntervalSec: row.maxIntervalSec,
    intermittent: row.intermittent,
    icd,
    /** How long the node may stay silent before it counts as stale: from its interval and ICD facts. */
    silenceWindowMs:
      row.connectionState === null
        ? null
        : silenceWindowMs({
            connectionState: row.connectionState as 'connected',
            subscriptionActive: row.subscriptionActive === true,
            maxIntervalSec: row.maxIntervalSec,
            intermittent: row.intermittent === true,
            icd: icd as never,
          }),
    lastRecoveredAt: row.lastRecoveredAt,
    fault: row.faultCode ? { code: row.faultCode, at: row.faultAt } : null,
    /** Events may have been missed since then; a recovery read is pending. */
    recovering: row.recoverFrom ? { unobservedSince: row.unobservedSince } : null,
  };
}

function parseJson(json: string | null): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}
