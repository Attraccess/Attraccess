// Pure helpers of the device-event service: the Actuation History entries it writes and the health rows it keeps.
import type { DeviceEventPayload, DeviceStatePayload, NodeHealth } from '@attraccess/matter-contract';
import type { ActuationEntry } from './actuation';
import type { DeviceAuditSubject } from './audit.service';
import type { EventObservation } from './change-bus';
import type { MatterEndpoint, MatterNode, MatterNodeHealth } from './entities';

export type Detail = string | number | boolean;
export type PendingAudit = {
  action: string;
  subject: DeviceAuditSubject;
  details: Record<string, Detail>;
  outcome?: 'succeeded' | 'failed';
};

export const max = (a: bigint | null, b: bigint): bigint => (a === null || b > a ? b : a);

export const bigOrNull = (value: string | null | undefined): bigint | null => {
  if (value === null || value === undefined) return null;
  try {
    return BigInt(value);
  } catch {
    return null;
  }
};

/** The health row of a node the sidecar has not reported yet. */
export function emptyHealthRow(nodeRef: string, now: string): MatterNodeHealth {
  return {
    nodeRef,
    healthState: 'unknown',
    knownHealthState: null,
    healthReason: null,
    healthSince: now,
    lastContactAt: null,
    connectionState: null,
    subscriptionActive: null,
    maxIntervalSec: null,
    intermittent: null,
    icd: null,
    lastRecoveredAt: null,
    faultCode: null,
    faultAt: null,
    lastEventNumber: null,
    recoverFrom: null,
    unobservedSince: null,
    commissionedFabrics: null,
    lastHealthAuditAt: null,
    updatedAt: now,
  };
}

export function historyAudit(
  entry: ActuationEntry,
  target: { node: MatterNode; endpoint: MatterEndpoint | null; fabricId: string },
  payload: DeviceEventPayload,
  observation: EventObservation,
  receivedAt: string,
): PendingAudit {
  return {
    action: entry.action,
    subject: { type: 'matter.node', ref: target.node.id },
    outcome: entry.action === 'matter.lock_operation_failed' ? 'failed' : 'succeeded',
    details: compact({
      nodeRef: target.node.id,
      endpointRef: target.endpoint?.id,
      fabricId: target.fabricId,
      nodeId: target.node.nodeId,
      endpointId: payload.endpointId,
      category: entry.category,
      origin: entry.origin,
      // A priming event the plugin had not seen was found, not watched: it counts as recovered.
      observation: observation === 'live' ? 'live' : 'recovered',
      eventNumber: payload.eventNumber,
      deviceTimestamp: payload.deviceTimestamp ?? undefined,
      systemTimestampMs: payload.systemTimestampMs ?? undefined,
      receivedAt,
      ...entry.details,
    }),
  };
}

/** OperationalCredentials (0x003E) CommissionedFabrics (0x0003): how many fabrics (administrators) the device has. */
export const isCommissionedFabrics = (payload: Pick<DeviceStatePayload, 'clusterId' | 'attributeId'>) =>
  payload.clusterId === 0x003e && payload.attributeId === 0x0003;

/** Another ecosystem gained or lost access: the device's fabric count went up or down. */
export function fabricsChangedAudit(
  target: { node: MatterNode; endpoint: MatterEndpoint | null; fabricId: string },
  payload: DeviceStatePayload,
  previous: number,
  observation: 'live' | 'recovered',
  receivedAt: string,
): PendingAudit {
  const count = payload.value as number;
  return {
    action: 'matter.administrators_changed',
    subject: { type: 'matter.node', ref: target.node.id },
    outcome: 'succeeded',
    details: compact({
      nodeRef: target.node.id,
      endpointRef: target.endpoint?.id,
      fabricId: target.fabricId,
      nodeId: target.node.nodeId,
      endpointId: payload.endpointId,
      category: 'security',
      origin: 'external_fabric',
      observation,
      change: count > previous ? 'fabric_added' : 'fabric_removed',
      commissionedFabrics: count,
      receivedAt,
    }),
  };
}

/** The lock moved with nothing of Attraccess's in flight: another fabric, the keypad or the knob moved it. */
export function lockStateChangedAudit(
  node: MatterNode,
  endpoint: MatterEndpoint,
  fabricId: string | undefined,
  change: { value: unknown; previousValue: unknown; observedAt: string },
): PendingAudit {
  return {
    action: 'matter.lock_state_changed',
    subject: { type: 'matter.node', ref: node.id },
    details: compact({
      nodeRef: node.id,
      endpointRef: endpoint.id,
      fabricId,
      nodeId: node.nodeId,
      endpointId: endpoint.endpointId,
      category: 'security',
      origin: 'unknown',
      observation: 'live',
      lockState: typeof change.value === 'number' ? change.value : undefined,
      previousLockState: typeof change.previousValue === 'number' ? change.previousValue : undefined,
      receivedAt: change.observedAt,
    }),
  };
}

export function compact(fields: Record<string, Detail | undefined | null>): Record<string, Detail> {
  const result: Record<string, Detail> = {};
  for (const [key, value] of Object.entries(fields)) if (value !== undefined && value !== null) result[key] = value;
  return result;
}

export function latest(...values: (string | null | undefined)[]): string | null {
  let best: string | null = null;
  for (const value of values) if (value && (best === null || Date.parse(value) > Date.parse(best))) best = value;
  return best;
}

export function parseIcd(json: string | null): NodeHealth['icd'] {
  if (!json) return null;
  try {
    return JSON.parse(json) as NodeHealth['icd'];
  } catch {
    return null;
  }
}

/** An operational health edge (unreachable, faulted, recovered), reported by the device's behaviour. */
export function healthAudit(
  node: MatterNode,
  fabricId: string | undefined,
  row: MatterNodeHealth,
  edge: { transition: string; next: string; previous: string | null },
  now: string,
): PendingAudit {
  return {
    action: 'matter.node_health_changed',
    subject: { type: 'matter.node', ref: node.id },
    details: compact({
      nodeRef: node.id,
      fabricId,
      nodeId: node.nodeId,
      category: 'operational',
      origin: 'device',
      observation: 'live',
      transition: edge.transition,
      healthState: edge.next,
      previousHealthState: edge.previous,
      reason: row.healthReason,
      fault: row.faultCode,
      receivedAt: now,
    }),
  };
}

/** Events from `from` to `to` may have been missed: the device no longer held them when they were read. */
export function gapAudit(
  nodeRef: string,
  node: MatterNode | null,
  fabricId: string | undefined,
  range: { from: bigint; to: bigint; unobservedSince: string | null },
  now: string,
): PendingAudit {
  return {
    action: 'matter.history_gap',
    subject: { type: 'matter.node', ref: nodeRef },
    details: compact({
      nodeRef,
      fabricId,
      nodeId: node?.nodeId,
      category: 'security',
      origin: 'unknown',
      observation: 'recovered',
      fromEventNumber: range.from.toString(),
      toEventNumber: range.to.toString(),
      unobservedSince: range.unobservedSince,
      receivedAt: now,
    }),
  };
}

/** The end of a plugin command, attributed to the system; the requester only when the command recorded one. */
export function outcomeAudit(
  node: MatterNode,
  endpoint: MatterEndpoint,
  fabricId: string | undefined,
  command: { clusterId: number; commandId: number; requestedBy: number | null },
  payload: { requestId: string; outcome: string; failureCode?: string | null },
  receivedAt: string,
): PendingAudit {
  return {
    action: 'matter.command_outcome',
    subject: { type: 'matter.node', ref: node.id },
    outcome: payload.outcome === 'reported' ? 'succeeded' : 'failed',
    details: compact({
      nodeRef: node.id,
      endpointRef: endpoint.id,
      fabricId,
      nodeId: node.nodeId,
      endpointId: endpoint.endpointId,
      category: 'security',
      origin: 'attraccess_command',
      observation: 'live',
      requestId: payload.requestId,
      outcome: payload.outcome,
      failure: payload.failureCode,
      clusterId: command.clusterId,
      commandId: command.commandId,
      requestedBy: command.requestedBy,
      receivedAt,
    }),
  };
}
