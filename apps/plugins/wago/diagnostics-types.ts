import type { DropReason } from './shared/capabilities';

export type Freshness = 'missing' | 'invalid' | 'future' | 'stale' | 'fresh';
export interface DiagnosticValue {
  kind: 'input' | 'output' | 'measurement';
  value: boolean | number;
  unit?: string;
  measurementKind?: 'live' | 'cumulative';
  sourceAt: string | null;
  receivedAt: string;
  streamId: string | null;
  sequence: number | null;
}
export interface DiagnosticChannelValue extends DiagnosticValue {
  sourceFreshness: Freshness;
  current: boolean;
  availabilityReason: string;
}
export interface WagoDiagnostics {
  controllerId: number;
  generatedAt: string;
  name: string;
  connectivity: string;
  heartbeatAt: string | null;
  heartbeatFreshness: Freshness;
  runtimeVersion: string;
  protocolVersion: string;
  capabilities: string[];
  incompatible: boolean;
  sequenceGaps: number | null;
  /** Messages the controller dropped unanswered, by reason; null for runtimes without bounded messages. */
  dropCounts: Record<DropReason, number> | null;
  activeStream: string | null;
  trackingExhausted: boolean;
  stateConnected: boolean | null;
  stateHardwareAvailable: boolean | null;
  stateSourceAt: string | null;
  manualOutputChannelIds?: string[];
  sequenceExplanation: string;
  configuration: {
    draftUpdatedAt: string | null;
    draftChanged: boolean;
    validationErrorCount: number;
    validationCodes: string[];
    validationErrors: Array<{ path: string; code: string }>;
    rejectionErrors: Array<{ path: string; code: string }>;
    publishedRevision: number | null;
    publishedState: string | null;
    appliedRevision: number | null;
    reportedRevision: number | null;
    revisionMismatch: boolean;
    rejected: boolean;
  };
  hardwareReadiness: 'unknown';
  hardwareReadinessReason: string;
  channels: Array<{
    id: string;
    profile: string;
    capabilities: string[];
    disconnectPolicy: { mode: string; timeoutMs?: number };
    safeState: string;
    samples: DiagnosticChannelValue[];
    current: boolean;
    fault: { code: string; receivedAt: string } | null;
    acknowledgement: {
      id: string;
      status: 'accepted' | 'duplicate' | 'rejected' | 'dispatch-failed' | 'timeout';
      receivedAt: string;
    } | null;
  }>;
  /**
   * Channels configured with `enabled: false`. The runtime never polls or publishes them, so they have
   * no samples and are not counted in `channels`. Always sent by this server; optional for older ones.
   */
  disabledChannels?: Array<{ id: string; profile: string; capabilities: string[]; availability: 'disabled' }>;
  faults: Array<{ channelId: string; code: string; receivedAt: string }>;
  references: Array<{
    nodeId: string;
    /** The resource of a resource-flow node; null for a global-flow node. */
    resourceId: number | null;
    /** The flow of the node. */
    flowId: number | null;
    /** The name of that flow; null when it could not be loaded. */
    flowName?: string | null;
    channelId: string;
    control: boolean;
    href: string;
    invalid: boolean;
    conflict: boolean;
    /** Resources whose other flows command the same channel, the node's own resource included. */
    conflictResourceIds: number[];
    /** Those flows. */
    conflictResourceFlows: Array<{ resourceId: number; flowId: number | null }>;
    /** Global flows that command the same channel. */
    conflictFlowIds: number[];
  }>;
  referencesTruncated: boolean;
  events: Array<{ kind: string; receivedAt: string }>;
  limitations: string[];
}

export interface WagoResourceConnection {
  /** Same observation as the controller diagnostics; unknown while not enrolled, updating or missing. */
  status: 'online' | 'offline' | 'unknown';
  /** The last heartbeat of an offline controller; null when none is known and for other states. */
  since: string | null;
}

export interface WagoResourceDiagnostics {
  resourceId: number;
  controllers: Array<
    WagoResourceConnection & {
      controllerId: number;
      name: string;
      unavailable: boolean;
      references: Array<
        WagoDiagnostics['references'][number] & {
          /** Resource flows that command the same channel: `id` and `name` are the resource's. */
          conflictResources: Array<{ id: number; name: string; flowId: number | null; flowName: string | null }>;
          /** Global flows that command the same channel; name is null when it could not be loaded. */
          conflictFlows: Array<{ id: number; name: string | null }>;
        }
      >;
      referencesTruncated: boolean;
    }
  >;
  invalidControllerReferences: number;
  truncated: boolean;
}
