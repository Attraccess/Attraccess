// The device REST API (`/api/matter/nodes`, `/endpoints`, `/reconciliation`). Types mirror backend/devices/views.ts.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import { matterRequest } from '../matterApi';
import type { CapabilityState, MatchedProfileView, PrimaryProfile } from '../../../shared/profiles';

export const LIFECYCLE_STATES = ['unclaimed', 'claimed', 'detached', 'archived', 'removed'] as const;
export type LifecycleState = (typeof LIFECYCLE_STATES)[number];
export type DetachedReason = 'absent_from_sidecar' | 'fabric_mismatch' | 'fabric_absent';

/**
 * The endpoint's primary profile. The catalogue is shared with the backend (`shared/profiles`: plain data, no
 * dependencies). An older backend may still send a key from before the catalogue: `primaryProfileOf` reads it.
 */
export { PRIMARY_PROFILES as PROFILES, primaryProfileOf } from '../../../shared/profiles';
export type { CapabilityState, CapabilityValueState, MatchedProfileView } from '../../../shared/profiles';
/** A primary profile, or a legacy key an older backend stored (read it with `primaryProfileOf`). */
export type ProfileKey = PrimaryProfile | (string & {});

export interface Metadata {
  displayName: string | null;
  description: string | null;
  location: string | null;
}

export interface NodeIdentity {
  vendorId: number | null;
  productId: number | null;
  vendorName: string | null;
  productName: string | null;
  serialNumber: string | null;
  uniqueId: string | null;
  hardwareVersion: number | null;
  softwareVersion: number | null;
  softwareVersionString: string | null;
  attestation: { status: string | null; checkedAt: string | null };
}

export const HEALTH_STATES = [
  'reachable',
  'sleeping',
  'stale',
  'unreachable',
  'faulted',
  'detached',
  'unknown',
] as const;
export type HealthState = (typeof HEALTH_STATES)[number];

/** A node's health (backend/devices/views.ts `healthView`). Null facts: the sidecar has not reported the node yet. */
export interface NodeHealthView {
  state: HealthState;
  since: string | null;
  reason: string | null;
  lastContactAt: string | null;
  connectionState: 'connected' | 'reconnecting' | 'disconnected' | 'discovering' | null;
  subscriptionActive: boolean | null;
  maxIntervalSec: number | null;
  intermittent: boolean | null;
  icd: { operatingMode: 'sit' | 'lit' | null; idleModeDurationSec: number | null; checkInRegistered: boolean } | null;
  silenceWindowMs: number | null;
  lastRecoveredAt: string | null;
  fault: { code: string; at: string | null } | null;
  recovering: { unobservedSince: string | null } | null;
}

export interface MatterNodeSummary {
  id: string;
  fabricRef: string;
  nodeId: string;
  lifecycleState: LifecycleState;
  detachedReason: DetachedReason | null;
  reachable: boolean | null;
  identity: NodeIdentity;
  metadata: Metadata;
  firstSeenAt: string;
  lastSeenAt: string;
  claimedAt: string | null;
  detachedAt: string | null;
  archivedAt: string | null;
  removedAt: string | null;
  removalReason: string | null;
  updatedAt: string;
  /** Only the list carries it: the number of live endpoints. */
  endpointCount?: number;
  /** Absent from an older backend. */
  health?: NodeHealthView;
}

export interface EndpointBridge {
  uniqueId: string | null;
  nodeLabel: string | null;
  vendorName: string | null;
  productName: string | null;
  serialNumber: string | null;
  reachable: boolean | null;
}

export interface MatterEndpointView {
  id: string;
  nodeRef: string;
  endpointId: number;
  parentEndpointId: number | null;
  deviceTypes: { deviceTypeId: number; revision: number }[];
  profile: ProfileKey;
  metadata: Metadata;
  bridged: EndpointBridge | null;
  lastSeenAt: string;
  removedAt: string | null;
}

export interface MatterEndpointDetail extends MatterEndpointView {
  clusters: {
    clusterId: number;
    role: string;
    revision: number;
    featureMap: number;
    attributeIds: number[];
    acceptedCommandIds: number[];
  }[];
  capabilities: { capability: string; sourceClusterId: number; details: unknown }[];
  /** Every matched standard profile in precedence order. Absent from an older backend. */
  profiles?: MatchedProfileView[];
}

/** Another administrator of the device: a fabric it is joined to. Read-only; Attraccess does not act for it. */
export interface NodeAdministrator {
  fabricIndex: number;
  vendorId: number | null;
  fabricLabel: string | null;
  isOwn: boolean;
}

export interface MatterNodeDetail extends MatterNodeSummary {
  /** Absent from an older backend. */
  administrators?: NodeAdministrator[];
  /** The device was commissioned although its attestation failed (a development override). */
  attestationOverridden?: boolean;
  fabric: { id: string; fabricId: string; status: string; label: string | null } | null;
  endpoints: MatterEndpointDetail[];
}

export interface StateEntry {
  stateKey: string;
  reported: { value: unknown; observedAt: string | null; receivedAt: string | null };
  freshness: 'fresh' | 'stale' | 'unknown';
  /** How long after `reported.observedAt` the entry turns stale. */
  staleAfterMs?: number;
  requested: { value: unknown; requestedAt: string | null };
  command: { state: string };
  confirmed: boolean;
  fault: { code: string; message: string; at: string } | null;
  uncertainActuation: boolean;
  /** Found different after a period nobody observed the device: not a change anyone watched happen. */
  changedWhileUnobserved?: { at: string } | null;
}

/** One Actuation History entry, newest first. */
export interface HistoryEntry {
  id: string;
  at: string;
  action: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  category: 'security' | 'operational' | 'ota';
  origin: string | null;
  observation: 'live' | 'recovered' | null;
  deviceTimestamp: string | null;
  endpointRef: string | null;
  details: Record<string, string | number | boolean | null>;
}
export interface HistoryPage {
  status: 'ok';
  items: HistoryEntry[];
  nextCursor: string | null;
}

export interface ReconciliationStatus {
  lastStartedAt: string | null;
  lastFinishedAt: string | null;
  lastResult: 'applied' | 'skipped_unavailable' | 'skipped_non_authoritative' | 'failed' | null;
  lastSummary: {
    reason?: string;
    changeCount: number;
    nodesListed: number;
    /** What started the run; triggers that arrived while one was queued are listed together. */
    triggers?: string[];
    /** The snapshot and event recovery that followed the inventory. */
    recovery?: { snapshotValues: number; eventsRecovered: number; gaps: number; pending: number };
  } | null;
  /** The trigger of the last run (`connect`, `sidecar_restart`, `node_restarted`, `manual`, …). */
  lastTrigger?: string | null;
  sidecarFabricId: string | null;
  events: Record<string, number>;
}

const api = createPluginApiClient('/api/matter');

export const listNodes = (includeInactive: boolean) =>
  api.request<MatterNodeSummary[]>('/nodes', { query: { includeInactive: includeInactive ? 'true' : undefined } });
export const getNode = (id: string) => api.request<MatterNodeDetail>(`/nodes/${encodeURIComponent(id)}`);
export const updateNode = (id: string, metadata: Partial<Metadata>) =>
  api.request<MatterNodeSummary>(`/nodes/${encodeURIComponent(id)}`, { method: 'PATCH', body: metadata });
export const updateEndpoint = (id: string, metadata: Partial<Metadata>) =>
  api.request<MatterEndpointView>(`/endpoints/${encodeURIComponent(id)}`, { method: 'PATCH', body: metadata });
export const getNodeHistory = (id: string, cursor?: string) =>
  api.request<HistoryPage>(`/nodes/${encodeURIComponent(id)}/history`, { query: { cursor } });
/** The per-attribute state and, from a backend with the profile catalogue, the normalized capabilities. */
export interface EndpointStateResponse {
  endpointRef: string;
  states: StateEntry[];
  capabilities?: CapabilityState[];
}
export const getEndpointState = (id: string) =>
  api.request<EndpointStateResponse>(`/endpoints/${encodeURIComponent(id)}/state`);

const action = <T = MatterNodeSummary>(id: string, name: string, body?: unknown) =>
  api.request<T>(`/nodes/${encodeURIComponent(id)}/${name}`, { method: 'POST', body: body ?? {} });
export const claimNode = (id: string, displayName?: string) => action(id, 'claim', displayName ? { displayName } : {});
export const repairNode = (id: string) => action(id, 'repair');
export const relinkNode = (id: string, sourceNodeId: string, confirmIdentityMismatch?: boolean) =>
  action(id, 'relink', { sourceNodeId, ...(confirmIdentityMismatch ? { confirmIdentityMismatch: true } : {}) });
export const archiveNode = (id: string) => action(id, 'archive');
export const restoreNode = (id: string) => action(id, 'restore');
export const forceRemoveNode = (id: string) => action(id, 'force-remove', { confirm: true });

/**
 * Removal from the fabric and sharing go through `matterRequest`, so a failure keeps the backend's `code` for the UI
 * to translate. The sharing codes come back once in the response body and are never part of a URL or a cache.
 */
export interface ShareWindow {
  manualCode: string;
  qrCode: string;
  expiresAt: string;
}
const nodePath = (id: string) => `/nodes/${encodeURIComponent(id)}`;
export const removeFromFabric = (id: string, mode: 'normal' | 'force') =>
  matterRequest<MatterNodeSummary>('POST', `${nodePath(id)}/remove`, { mode, confirm: true });
export const openShareWindow = (id: string, timeoutSec?: number) =>
  matterRequest<ShareWindow>('POST', `${nodePath(id)}/share`, timeoutSec === undefined ? {} : { timeoutSec });
export const closeShareWindow = (id: string) => matterRequest<{ closed: boolean }>('DELETE', `${nodePath(id)}/share`);

export const getReconciliation = () => api.request<ReconciliationStatus>('/reconciliation');
export const runReconciliation = () =>
  api.request<ReconciliationStatus>('/reconciliation', { method: 'POST', body: {} });
