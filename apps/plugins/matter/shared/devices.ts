// Response shapes of the device REST API, shared by the backend views and the plugin frontend. Everything is read live
// from the sidecar; devices are addressed by their node ID (a decimal string) and endpoint number.
import type { CapabilityState, Freshness, MatchedProfileView, ValueQuality } from './profiles/capability-state';
import type { PrimaryProfile } from './profiles';
import { HEALTH_VALUES } from './profiles/node';

/** The node health states: the same list as the enum of the health profile. */
export const HEALTH_STATES = HEALTH_VALUES;
export type HealthState = (typeof HEALTH_STATES)[number];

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
  /** A device fault that is still active (`lock_jammed`, `door_jammed`). */
  fault: { code: string } | null;
}

export interface DeviceIdentity {
  vendorId: number | null;
  productId: number | null;
  vendorName: string | null;
  productName: string | null;
  serialNumber: string | null;
  uniqueId: string | null;
  hardwareVersion: number | null;
  softwareVersion: number | null;
  softwareVersionString: string | null;
  attestation: { status: string; checkedAt: string | null };
}

export interface NodeSummaryView {
  nodeId: string;
  /** The device's own name (Basic Information NodeLabel). */
  nodeLabel: string | null;
  labelWritable: boolean;
  reachable: boolean;
  identity: DeviceIdentity;
  endpointCount: number;
  health: NodeHealthView;
}

/** The devices in the fabric now. */
export interface NodeListView {
  fabricId: string | null;
  nodes: NodeSummaryView[];
}

/** Another administrator of the device: a fabric it is joined to. Read-only; Attraccess does not act for it. */
export interface NodeAdministrator {
  fabricIndex: number;
  vendorId: number | null;
  fabricLabel: string | null;
  isOwn: boolean;
}

export interface EndpointBridge {
  uniqueId: string | null;
  nodeLabel: string | null;
  vendorName: string | null;
  productName: string | null;
  serialNumber: string | null;
  reachable: boolean | null;
}

export interface EndpointView {
  endpointId: number;
  parentEndpointId: number | null;
  deviceTypes: { deviceTypeId: number; revision: number }[];
  profile: PrimaryProfile;
  /** The endpoint's own name, from the device: NodeLabel, otherwise a User or Fixed Label. */
  label: string | null;
  labelWritable: boolean;
  labels: { label: string; value: string }[];
  /** For a bridged device: its Unique ID is what refers to it, with the endpoint number. */
  bridged: EndpointBridge | null;
  clusters: {
    clusterId: number;
    role: 'server' | 'client';
    revision: number | null;
    featureMap: number | null;
    attributeIds: number[];
    acceptedCommandIds: number[];
  }[];
  /** Every matched standard profile in precedence order. */
  profiles: MatchedProfileView[];
}

export interface NodeDetailView extends NodeSummaryView {
  fabricId: string;
  administrators: NodeAdministrator[];
  /** True when the node was commissioned although attestation failed (development override). */
  attestationOverridden: boolean;
  observedAt: string | null;
  endpoints: EndpointView[];
}

export type CommandState = 'none' | 'requested' | 'accepted' | 'reported' | 'uncertain' | 'failed';

/** One attribute of an endpoint: what the device reports now, and what Attraccess last asked for. */
export interface StateEntryView {
  stateKey: string;
  reported: {
    value: unknown;
    observedAt: string | null;
    quality: ValueQuality | null;
    source: string | null;
  };
  freshness: Freshness;
  requested: { value: unknown; requestedAt: string | null; requestId: string | null };
  command: { state: CommandState };
  /** True when the reported value is what the last command asked for and confirmed it. */
  confirmed: boolean;
  /** The outcome of the last command is unknown. */
  uncertainActuation: boolean;
}

export interface EndpointStateView {
  nodeId: string;
  endpointId: number;
  states: StateEntryView[];
  capabilities: CapabilityState[];
}

/** One history entry of a node, newest first, read from the audit log alone. */
export interface HistoryEntryView {
  id: string;
  at: string;
  action: string;
  outcome: 'attempted' | 'succeeded' | 'failed';
  category: string;
  origin: string | null;
  observation: string | null;
  /** When the device stamped it; null for devices without a clock (then `at` is when the plugin learned of it). */
  deviceTimestamp: string | null;
  endpointId: number | null;
  details: Record<string, string | number | boolean | null>;
}

export interface HistoryPageView {
  status: 'ok';
  items: HistoryEntryView[];
  nextCursor: string | null;
}

/** One battery of the fabric (a Power Source endpoint with a battery), for the Batteries tab and the device list. */
export interface BatteryOverviewRow {
  nodeId: string;
  endpointId: number;
  /** The name people know the device by: its label, else its product. */
  name: string;
  health: HealthState;
  /** Null when the device does not report it: never shown as 0. */
  percent: number | null;
  chargeLevel: 'ok' | 'warning' | 'critical' | null;
  replacementNeeded: boolean | null;
  chargingFault: boolean | null;
  /** Type and quantity as shown ("4 × AA"), null when the device does not say. */
  batteryType: string | null;
  /** When Attraccess last saw the battery replaced (a jump in charge, or the replacement flag clearing). */
  lastReplaced: string | null;
  /** A value of the battery asks for attention now (low, critical, to replace, a charging fault). */
  attention: boolean;
}

/** A value of the fabric that is an alarm now (smoke, a leak, a jammed lock). */
export interface AlarmOverviewRow {
  nodeId: string;
  endpointId: number;
  name: string;
  profileKey: string;
  valueKey: string;
  labelKey: string;
  value: string | number | boolean | null;
}

/** What stands out across the fabric: every battery and every active alarm. */
export interface DeviceOverviewView {
  batteries: BatteryOverviewRow[];
  alarms: AlarmOverviewRow[];
}
