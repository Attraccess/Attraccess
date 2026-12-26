import {
  carrierReasonSchema,
  commissioningFailureCodeSchema,
  commissioningStepSchema,
} from '@attraccess/matter-contract';
import type { PluginAuditDomainDeclaration } from '@attraccess/plugins-backend-sdk';
import { COMMAND_REASONS, COMMAND_RESULTS, PROFILE_KEYS } from '../../shared/profiles';
import { HEALTH_STATES } from '../../shared/devices';

// Every entry is a snapshot that reads on its own: names, numbers and readable labels as they were, never a reference
// to a record of the plugin or the sidecar, and never a secret, a setup code or a sharing code.

const UUID_FIELD = { type: 'string', pattern: '[0-9a-f-]{36}' } as const;
const DECIMAL_ID_FIELD = { type: 'string', pattern: '[0-9]{1,20}' } as const;
/** A name the device gave itself (Matter strings are at most 32 bytes, so never more than 32 characters). */
const DEVICE_TEXT = { type: 'string', maxLength: 32 } as const;
const LABEL = { type: 'string', maxLength: 64 } as const;
/** The shape of the identifiers the flow engine gives a run or a node (base64url, nanoid or UUID). */
export const FLOW_REF_PATTERN = '[A-Za-z0-9_-]{1,128}';
const FLOW_REF = { type: 'string', pattern: FLOW_REF_PATTERN, maxLength: 128 } as const;
const COUNT = { type: 'number', integer: true, min: 0 } as const;
const ENUM_VALUE = { type: 'number', integer: true, min: 0, max: 255 } as const;
const ISO_TIME = {
  type: 'string',
  pattern: '[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,3})?Z',
} as const;

export const HISTORY_CATEGORIES = ['security', 'operational', 'ota'] as const;
const CATEGORY = { category: { type: 'string', oneOf: HISTORY_CATEGORIES } } as const;

/** Who and what an entry about a device is: written with every one of them. */
const SUBJECT_FIELDS = {
  subjectLabel: { type: 'string', maxLength: 128 },
  fabricId: DECIMAL_ID_FIELD,
  nodeId: DECIMAL_ID_FIELD,
  endpointId: { type: 'number', integer: true, min: 0, max: 65_534 },
  uniqueId: DEVICE_TEXT,
  nodeLabel: DEVICE_TEXT,
  vendorName: DEVICE_TEXT,
  productName: DEVICE_TEXT,
  serialNumber: DEVICE_TEXT,
} as const;
const NODE_FIELDS = { ...SUBJECT_FIELDS, ...CATEGORY } as const;

// Commissioning (ATT-1002). Finding types are the names of attestation findings (`PaaNotTrusted`, ...).
const SESSION_REF = { sessionRef: UUID_FIELD } as const;
/** Every session entry; one about a known node (the one added, or the one already in the fabric) also names it. */
const SESSION_FIELDS = { ...SESSION_REF, subjectLabel: SUBJECT_FIELDS.subjectLabel } as const;
const SESSION_NODE_FIELDS = { ...SESSION_REF, ...SUBJECT_FIELDS } as const;
const COMMISSIONING_STEPS = commissioningStepSchema.options;
const FINDINGS = { findings: { type: 'string', pattern: '[A-Za-z0-9_,]{0,512}', maxLength: 512 } } as const;
/** Why the plugin ended a session as `interrupted`. */
export const INTERRUPT_REASONS = ['sidecar_restart', 'connection_lost', 'timeout', 'plugin_restart'] as const;
export type InterruptReason = (typeof INTERRUPT_REASONS)[number];

// Actuation History (ATT-1004): what the device itself reported, recorded as the system with where it came from.
// Never an Attraccess user who did not act; never telemetry. `category` separates security entries (actuations, lock
// errors and alarms, door state, command outcomes, administrators, gaps) from operational ones (health edges, names);
// `ota` is reserved for firmware updates.
export const ACTUATION_ORIGINS = [
  'attraccess_command',
  'external_fabric',
  'manual',
  'keypad',
  'automatic',
  'schedule',
  'device',
  'unknown',
] as const;
export type ActuationOrigin = (typeof ACTUATION_ORIGINS)[number];
export const OBSERVATIONS = ['live', 'recovered'] as const;
export const HEALTH_TRANSITIONS = ['unreachable', 'faulted', 'recovered'] as const;

/** What every history entry of a device event carries. */
const HISTORY_COMMON = {
  ...NODE_FIELDS,
  origin: { type: 'string', oneOf: ACTUATION_ORIGINS },
  originLabel: LABEL,
  observation: { type: 'string', oneOf: OBSERVATIONS },
  receivedAt: ISO_TIME,
} as const;
/** The device's own stamp of an event. */
const EVENT_FIELDS = {
  ...HISTORY_COMMON,
  eventNumber: DECIMAL_ID_FIELD,
  deviceTimestamp: ISO_TIME,
  /** Milliseconds since the device booted, for devices without a clock. */
  systemTimestampMs: COUNT,
} as const;
const LOCK_FIELDS = {
  lockOperationType: ENUM_VALUE,
  lockOperationTypeLabel: LABEL,
  operationSource: ENUM_VALUE,
  operationSourceLabel: LABEL,
  userIndex: COUNT,
  fabricIndex: ENUM_VALUE,
} as const;
const HISTORY_ACTIONS = [
  { action: 'matter.lock_operated', subjectTypes: ['matter.node'], details: { ...EVENT_FIELDS, ...LOCK_FIELDS } },
  {
    action: 'matter.lock_operation_failed',
    subjectTypes: ['matter.node'],
    details: { ...EVENT_FIELDS, ...LOCK_FIELDS, operationError: ENUM_VALUE, operationErrorLabel: LABEL },
  },
  {
    action: 'matter.lock_alarm',
    subjectTypes: ['matter.node'],
    details: { ...EVENT_FIELDS, alarm: ENUM_VALUE, alarmLabel: LABEL },
  },
  {
    action: 'matter.door_state_changed',
    subjectTypes: ['matter.node'],
    details: { ...EVENT_FIELDS, doorState: ENUM_VALUE, doorStateLabel: LABEL },
  },
  {
    action: 'matter.lock_user_changed',
    subjectTypes: ['matter.node'],
    details: {
      ...EVENT_FIELDS,
      lockDataType: ENUM_VALUE,
      lockDataTypeLabel: LABEL,
      dataOperationType: ENUM_VALUE,
      dataOperationTypeLabel: LABEL,
      operationSource: ENUM_VALUE,
      operationSourceLabel: LABEL,
      userIndex: COUNT,
      fabricIndex: ENUM_VALUE,
    },
  },
  {
    action: 'matter.lock_state_changed',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      lockState: ENUM_VALUE,
      lockStateLabel: LABEL,
      previousLockState: ENUM_VALUE,
      previousLockStateLabel: LABEL,
    },
  },
  {
    action: 'matter.command_outcome',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      requestId: UUID_FIELD,
      // `requested` or the final result. `reported` and `failed` are entries written before ATT-1011.
      outcome: { type: 'string', oneOf: ['requested', ...COMMAND_RESULTS, 'reported', 'failed'] },
      reason: { type: 'string', oneOf: COMMAND_REASONS },
      failure: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      clusterId: COUNT,
      commandId: COUNT,
      correlationId: UUID_FIELD,
      profile: { type: 'string', oneOf: PROFILE_KEYS },
      command: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      confirmed: { type: 'boolean' },
      commandOrigin: { type: 'string', oneOf: ['direct', 'flow', 'restore'] },
      // The flow run and node that sent a flow's command.
      flowRunId: FLOW_REF,
      flowNodeId: FLOW_REF,
      requestedBy: { type: 'number', integer: true, min: 1 },
      lateReport: { type: 'boolean' },
      lateReportAt: ISO_TIME,
      matchesRequested: { type: 'boolean' },
    },
  },
  {
    action: 'matter.administrators_changed',
    subjectTypes: ['matter.node'],
    details: {
      ...EVENT_FIELDS,
      change: { type: 'string', oneOf: ['fabric_added', 'fabric_removed', 'access_control_changed', 'node_left'] },
      commissionedFabrics: COUNT,
      previousCommissionedFabrics: COUNT,
    },
  },
  {
    action: 'matter.history_gap',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      fromEventNumber: DECIMAL_ID_FIELD,
      toEventNumber: DECIMAL_ID_FIELD,
      unobservedSince: ISO_TIME,
    },
  },
  {
    action: 'matter.node_health_changed',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      transition: { type: 'string', oneOf: HEALTH_TRANSITIONS },
      healthState: { type: 'string', oneOf: HEALTH_STATES },
      previousHealthState: { type: 'string', oneOf: HEALTH_STATES },
      reason: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      fault: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
    },
  },
  // Reserved for firmware updates (OTA); nothing records it yet.
  {
    action: 'matter.ota_update',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_FIELDS,
      state: { type: 'string', oneOf: ['queued', 'transferring', 'applied', 'failed'] },
      targetSoftwareVersion: COUNT,
    },
  },
] as const;
const COMMISSIONING_ACTIONS = [
  {
    action: 'matter.commissioning_started',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_FIELDS, attestationOverride: { type: 'boolean' } },
  },
  {
    action: 'matter.commissioning_failed',
    subjectTypes: ['matter.commissioning_session'],
    details: {
      ...SESSION_NODE_FIELDS,
      failure: { type: 'string', oneOf: commissioningFailureCodeSchema.options },
      step: { type: 'string', oneOf: COMMISSIONING_STEPS },
      ...FINDINGS,
      existingNodeId: DECIMAL_ID_FIELD,
      // Why the Bluetooth carrier could not carry the attempt (`carrier_unavailable`, `ble_disconnected`).
      carrierReason: { type: 'string', oneOf: carrierReasonSchema.options },
    },
  },
  {
    action: 'matter.commissioning_interrupted',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_FIELDS, reason: { type: 'string', oneOf: INTERRUPT_REASONS } },
  },
  { action: 'matter.commissioning_cancelled', subjectTypes: ['matter.commissioning_session'], details: SESSION_FIELDS },
  {
    // The dangerous development override: the attempt went on although attestation failed.
    action: 'matter.commissioning_attestation_overridden',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_FIELDS, ...FINDINGS },
  },
  {
    action: 'matter.node_commissioned',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_FIELDS,
      ...SESSION_REF,
      attestation: { type: 'string', oneOf: ['verified', 'overridden'] },
      // The warning- and info-level finding types a verified attestation still reported.
      ...FINDINGS,
    },
  },
  {
    action: 'matter.commissioning_finished',
    subjectTypes: ['matter.commissioning_session'],
    details: {
      ...SESSION_NODE_FIELDS,
      nameSet: { type: 'boolean' },
      endpointNames: { type: 'number', integer: true, min: 0, max: 256 },
    },
  },
  {
    action: 'matter.node_label_changed',
    subjectTypes: ['matter.node'],
    details: { ...NODE_FIELDS, previousNodeLabel: DEVICE_TEXT },
  },
  { action: 'matter.node_removed_from_fabric', subjectTypes: ['matter.node'], details: NODE_FIELDS },
  { action: 'matter.node_force_removed_from_fabric', subjectTypes: ['matter.node'], details: NODE_FIELDS },
  {
    action: 'matter.node_removal_failed',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_FIELDS,
      mode: { type: 'string', oneOf: ['normal', 'force'] },
      reason: {
        type: 'string',
        oneOf: ['device_unreachable', 'timeout', 'busy', 'sidecar_unavailable', 'not_found', 'internal'],
      },
    },
  },
  {
    // The sharing code itself is never recorded: only that a window was opened, and for how long.
    action: 'matter.node_shared',
    subjectTypes: ['matter.node'],
    details: { ...NODE_FIELDS, timeoutSec: { type: 'number', integer: true, min: 180, max: 900 } },
  },
  {
    action: 'matter.node_share_revoked',
    subjectTypes: ['matter.node'],
    details: { ...NODE_FIELDS, closed: { type: 'boolean' } },
  },
  { action: 'matter.node_share_expired', subjectTypes: ['matter.node'], details: NODE_FIELDS },
] as const satisfies PluginAuditDomainDeclaration['actions'];

export const MATTER_AUDIT_DOMAIN: PluginAuditDomainDeclaration = {
  domain: 'matter',
  labels: { en: 'Matter', de: 'Matter' },
  actions: [
    {
      action: 'matter.connection_saved',
      subjectTypes: ['matter.connection'],
      // Flags and a scheme only: never the URL, the credential or the certificate.
      details: {
        credentialChanged: { type: 'boolean' },
        caChanged: { type: 'boolean' },
        scheme: { type: 'string', oneOf: ['http', 'https'] },
      },
    },
    { action: 'matter.connection_removed', subjectTypes: ['matter.connection'] },
    { action: 'matter.connection_reconnect_requested', subjectTypes: ['matter.connection'] },
    {
      action: 'matter.fabric_created',
      subjectTypes: ['matter.fabric'],
      details: { subjectLabel: SUBJECT_FIELDS.subjectLabel, fabricId: DECIMAL_ID_FIELD },
    },
    ...COMMISSIONING_ACTIONS,
    ...HISTORY_ACTIONS,
  ],
};
