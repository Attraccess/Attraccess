// The device list, detail, health and subject facts, read live from the sidecar on every call. Nothing is cached: while
// the sidecar cannot answer, the reads fail and the page shows that, never stale data.
import type { DeviceFacts, NodeHealth, OperationResponse } from '@attraccess/matter-contract';
import { HttpException, Inject, Injectable } from '@nestjs/common';
import type { NodeDetailView, NodeHealthView, NodeListView, NodeSummaryView, EndpointView } from '../../shared/devices';
import { SidecarClientError } from '../client/errors';
import { MatterConnectionService } from '../connection/connection.service';
import { STORAGE_UNAVAILABLE } from '../fabric/errors';
import { matchedProfileView, reachableFrom } from '../profiles/capabilities';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles, primaryProfile } from '../profiles/matching';
import type { AuditSubject } from './subject';

export type SidecarNode = OperationResponse<'inventory.get'>;
export type SidecarEndpoint = SidecarNode['endpoints'][number];

/** Why a live read cannot be answered, with the HTTP status the page shows it by. */
const FAILURES: Readonly<Record<string, [number, string]>> = {
  storage_unavailable: [503, STORAGE_UNAVAILABLE],
  fabric_absent: [409, 'There is no Matter fabric yet.'],
  not_found: [404, 'There is no such device in the fabric.'],
  timeout: [504, 'The Matter sidecar did not answer in time.'],
};

export function liveReadError(error: unknown): unknown {
  if (!(error instanceof SidecarClientError)) return error;
  const known = FAILURES[error.code];
  const [status, message] = known ?? [503, 'The Matter sidecar is not available.'];
  const code = known ? error.code : 'sidecar_unavailable';
  return new HttpException({ code, message }, status);
}

const UNKNOWN_HEALTH: NodeHealthView = {
  state: 'unknown',
  since: null,
  reason: null,
  lastContactAt: null,
  connectionState: null,
  subscriptionActive: null,
  maxIntervalSec: null,
  intermittent: null,
  icd: null,
  fault: null,
};

export function healthView(health: NodeHealth | undefined): NodeHealthView {
  if (!health) return UNKNOWN_HEALTH;
  const { icd } = health;
  return {
    state: health.state,
    since: health.stateSince,
    reason: health.reason,
    lastContactAt: health.lastAliveAt,
    connectionState: health.connectionState,
    subscriptionActive: health.subscriptionActive,
    maxIntervalSec: health.maxIntervalSec,
    intermittent: health.intermittent,
    icd: icd && {
      operatingMode: icd.operatingMode,
      idleModeDurationSec: icd.idleModeDurationSec,
      checkInRegistered: icd.checkInRegistered,
    },
    fault: health.fault ? { code: health.fault } : null,
  };
}

const text = (value: string | null | undefined) => value || null;

/** Who `endpointId` is: the bridged device on a bridged endpoint, otherwise the node. */
export function factsOf(node: SidecarNode, endpointId?: number | null): DeviceFacts {
  const bridged = node.endpoints.find((endpoint) => endpoint.endpointId === endpointId)?.bridged;
  const source = bridged ?? node;
  return {
    uniqueId: text(source.uniqueId),
    nodeLabel: text(source.nodeLabel),
    vendorName: text(source.vendorName),
    productName: text(source.productName),
    serialNumber: text(source.serialNumber),
  };
}

export function summaryView(node: SidecarNode, health: NodeHealth | undefined): NodeSummaryView {
  return {
    nodeId: node.nodeId,
    nodeLabel: node.nodeLabel,
    labelWritable: node.labelWritable,
    reachable: node.reachable,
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
      attestation: node.attestation as NodeSummaryView['identity']['attestation'],
    },
    endpointCount: node.endpoints.length,
    health: healthView(health),
  };
}

export function endpointView(
  node: SidecarNode,
  endpoint: SidecarEndpoint,
  health: NodeHealth | undefined,
  endpointReachable: boolean | null = null,
): EndpointView {
  const input = matchInputOf(endpoint);
  const context = {
    vendorId: node.vendorId,
    productId: node.productId,
    health: health ? { state: health.state, since: health.stateSince } : null,
    endpointReachable: endpointReachable ?? reachableFrom(endpoint.bridged?.reachable),
  };
  return {
    endpointId: endpoint.endpointId,
    parentEndpointId: endpoint.parentEndpointId,
    deviceTypes: endpoint.deviceTypes,
    profile: primaryProfile(input),
    label: endpoint.label,
    labelWritable: endpoint.labelWritable,
    labels: endpoint.labels,
    // The contract's inferred types read as optional under the specs' compiler options; the values are validated.
    bridged: endpoint.bridged as EndpointView['bridged'],
    clusters: endpoint.clusters as EndpointView['clusters'],
    profiles: matchProfiles(input).map((match) => matchedProfileView(match, context)),
  };
}

/** The name people know an endpoint's device by: the endpoint's label, the node's, else its product. */
export function deviceNameOf(live: LiveNode, endpointId: number): string {
  const endpoint = live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
  const facts = factsOf(live.node, endpointId);
  return endpoint?.label || facts.nodeLabel || facts.productName || `Matter ${live.node.nodeId}`;
}

export type LiveNode = { fabricId: string; node: SidecarNode; health: NodeHealth | undefined };

@Injectable()
export class MatterDeviceReadService {
  constructor(@Inject(MatterConnectionService) private readonly connectionService: MatterConnectionService) {}

  private get connection() {
    return this.connectionService.connection;
  }

  private async healthByNode(): Promise<Map<string, NodeHealth>> {
    const { nodes } = await this.connection.request('subscriptions.list');
    return new Map(nodes.map((health) => [health.nodeId, health]));
  }

  async list(): Promise<NodeListView> {
    try {
      const [inventory, health] = await Promise.all([this.connection.request('inventory.list'), this.healthByNode()]);
      return {
        fabricId: inventory.fabricId,
        nodes: inventory.nodes.map((node) => summaryView(node, health.get(node.nodeId))),
      };
    } catch (error) {
      throw liveReadError(error);
    }
  }

  /** Every node with its health and fabric, read once; throws the HTTP error a page shows. */
  async liveNodes(): Promise<LiveNode[]> {
    try {
      const [inventory, health] = await Promise.all([this.connection.request('inventory.list'), this.healthByNode()]);
      const fabricId = inventory.fabricId ?? '';
      return inventory.nodes.map((node) => ({ fabricId, node, health: health.get(node.nodeId) }));
    } catch (error) {
      throw liveReadError(error);
    }
  }

  /** One node with its health and fabric; throws the HTTP error a page shows. */
  async node(nodeId: string): Promise<LiveNode> {
    try {
      const [fabric, node, health] = await Promise.all([
        this.connection.request('fabric.get'),
        this.connection.request('inventory.get', { params: { nodeId } }),
        this.healthByNode(),
      ]);
      return { fabricId: fabric.fabricId ?? '', node, health: health.get(nodeId) };
    } catch (error) {
      throw liveReadError(error);
    }
  }

  async detail(nodeId: string): Promise<NodeDetailView> {
    const { fabricId, node, health } = await this.node(nodeId);
    return {
      ...summaryView(node, health),
      fabricId,
      administrators: node.administrators as NodeDetailView['administrators'],
      attestationOverridden: node.attestation.status === 'unverified',
      observedAt: node.observedAt,
      endpoints: node.endpoints.map((endpoint) => endpointView(node, endpoint, health)),
    };
  }

  async health(nodeId: string): Promise<NodeHealthView> {
    return healthView((await this.node(nodeId)).health);
  }

  /** The fabric the sidecar has now, or null when it cannot tell. */
  async fabricId(): Promise<string | null> {
    try {
      return (await this.connection.request('fabric.get')).fabricId;
    } catch {
      return null;
    }
  }

  /** The audit subject of a node as it is now; with what is known when the sidecar cannot say. */
  async subject(nodeId: string, endpointId?: number | null): Promise<Extract<AuditSubject, { type: 'matter.node' }>> {
    const fabricId = await this.fabricId();
    let device: DeviceFacts | null = null;
    try {
      device = factsOf(await this.connection.request('inventory.get', { params: { nodeId } }), endpointId);
    } catch {
      // The node left or the sidecar is gone: the entry still names the node and fabric.
    }
    return { type: 'matter.node', fabricId, nodeId, endpointId, device };
  }
}
