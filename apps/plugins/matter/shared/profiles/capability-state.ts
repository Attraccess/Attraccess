// Response shapes of matched profiles and normalized capability state, shared by the backend views and the plugin
// frontend.
import type { Constraints, ProfileGroup, ProfileKey, ProfileWarning, SafetyClass, Unit } from './types';

/** Whether this plugin can serve the profile on this endpoint, from its clusters, attributes and features. */
export type Support = 'supported' | 'partial' | 'unsupported';
/** Informational only: whether Attraccess tested this product with this profile. It never gates usage. */
export type TestedStatus = 'tested_by_attraccess' | 'not_tested';
/** Why a value is unknown. */
export type UnknownReason = 'not_reported' | 'null_from_device' | 'malformed' | 'out_of_range' | 'unsupported_feature';
export type CommandUnavailableReason = 'not_accepted' | 'faulted' | 'unreachable' | 'feature_missing';

/**
 * The rules that make a command available, in the order they are checked; the first one that fails gives the reason.
 * Every command of the catalogue follows them (`GET /matter/profiles` lists them per command).
 */
export const COMMAND_AVAILABILITY_RULES = [
  { rule: 'feature_allows', reason: 'feature_missing' },
  { rule: 'in_accepted_command_list', reason: 'not_accepted' },
  { rule: 'node_not_faulted', reason: 'faulted' },
  { rule: 'node_reachable_or_sleeping', reason: 'unreachable' },
  { rule: 'bridged_device_reachable', reason: 'unreachable' },
] as const satisfies readonly { rule: string; reason: CommandUnavailableReason }[];
export type CommandAvailabilityRule = (typeof COMMAND_AVAILABILITY_RULES)[number];
export type ValueQuality = 'good' | 'uncertain' | 'fault' | 'unavailable';
export type Freshness = 'fresh' | 'stale' | 'unknown';

/** An argument as this device offers it: whether it is offered, and the bounds and choices the device reports. */
export interface ArgumentAvailability {
  name: string;
  available: boolean;
  /** Wire bounds, narrowed by what the device reports (a light's physical colour temperature range). */
  min: number | null;
  max: number | null;
  step: number | null;
  /** The wire values offered for an `enum` argument (a fan's modes by its FanModeSequence); null: all of them. */
  options: number[] | null;
}

export interface CommandAvailability {
  id: string;
  name: string;
  labelKey: string;
  /** `invoke`: a cluster command (`commandId`). `writeAttribute`: an attribute write (`commandId` is its attribute). */
  kind: 'invoke' | 'writeAttribute';
  clusterId: number;
  commandId: number;
  available: boolean;
  reason: CommandUnavailableReason | null;
  arguments: ArgumentAvailability[];
}

/** One profile an endpoint matches. */
export interface MatchedProfileView {
  key: ProfileKey;
  group: ProfileGroup;
  labelKey: string;
  /** The device-type variant (`plug`, `light`, `relay`, …), or null when the device type does not name one. */
  variant: string | null;
  variantLabelKey: string | null;
  support: Support;
  tested: TestedStatus;
  /** What is absent: `attribute:<cluster>.<attribute>`, `feature:<cluster>.<feature>`. */
  missing: string[];
  safetyClass: SafetyClass;
  /** The warning shown with the profile's controls. */
  warning: ProfileWarning | null;
  /** The typed commands the profile offers, with their availability now. */
  commands: CommandAvailability[];
}

/** A cumulative energy counter that restarted (`reset`) or wrapped at the int64 limit (`wrap`). */
export interface CounterEvent {
  kind: 'reset' | 'wrap';
  /** The counter before the event, in kWh. */
  previousValue: number | null;
  /** When the report that showed the event was observed. */
  at: string;
}

/** Where a value came from: for Diagnostics only. */
export interface RawProvenance {
  clusterId: number;
  attributeId: number;
  stateKey: string;
  value: unknown;
  source: string | null;
}

export interface CapabilityValueState {
  key: string;
  labelKey: string;
  /** Null when unknown; `unknownReason` says why. */
  value: number | boolean | string | null;
  unit: Unit | null;
  unknownReason: UnknownReason | null;
  quality: ValueQuality | null;
  freshness: Freshness;
  observedAt: string | null;
  constraints: Constraints | null;
  fault: { code: string; message: string; at: string } | null;
  /** The outcome of a command on this value is unknown. */
  uncertainActuation: boolean;
  /** The value is one the manifest marks as an alarm (smoke, a leak, a jammed lock): it stands out. */
  alarm: boolean;
  /** The value asks for attention without being an alarm (a low battery, a hardware fault). */
  attention: boolean;
  /** Energy only. */
  kind?: 'cumulative' | 'periodic';
  /** Energy only: the measurement's period (epoch seconds and system time in ms, as the device sent them). */
  period?: {
    startTimestamp: number | null;
    endTimestamp: number | null;
    startSystime: number | null;
    endSystime: number | null;
  } | null;
  /** Cumulative energy only: the last reset or wrap of the counter. */
  counterEvent?: CounterEvent | null;
  raw: RawProvenance | null;
}

/** A matched profile with its normalized values. */
export interface CapabilityState extends MatchedProfileView {
  primaryValue: string;
  values: CapabilityValueState[];
}
