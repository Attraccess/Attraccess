import { commissioningFailureCodeSchema, commissioningStepSchema } from '@attraccess/matter-contract';
import type { PluginAuditDomainDeclaration } from '@attraccess/plugins-backend-sdk';
import { COMMAND_REASONS, COMMAND_RESULTS, PROFILE_KEYS } from '../../shared/profiles';

const UUID_FIELD = { type: 'string', pattern: '[0-9a-f-]{36}' } as const;
const DECIMAL_ID_FIELD = { type: 'string', pattern: '[0-9]{1,20}' } as const;
const NODE_REF = { nodeRef: UUID_FIELD } as const;
const FABRIC_ID = { fabricId: DECIMAL_ID_FIELD } as const;
const NODE_ID = { nodeId: DECIMAL_ID_FIELD } as const;
const DETACHED_REASONS = ['absent_from_sidecar', 'fabric_mismatch', 'fabric_absent'] as const;
/**
 * Reconciliation entries: `system` when an automatic trigger ran it. Those entries carry the system principal as the
 * actor, never a user.
 */
const INITIATOR = { initiator: { type: 'string', oneOf: ['system', 'administrator'] } } as const;
const KEY_ID_FIELD = { keyId: { type: 'string', pattern: '[0-9a-f-]{16}' } } as const;
const BACKUP_REF = { backupRef: UUID_FIELD } as const;
const GENERATION = { fabricGeneration: { type: 'number', integer: true, min: 0 } } as const;
const BACKUP_TRIGGERS = ['manual', 'fabric_created', 'restore', 'daily', 'fabric_changed', 'pre_restore'] as const;
// Closed sets of non-secret reason codes: never a message, never anything the sidecar or a file said.
const BACKUP_FAILURES = [
  'inconsistent',
  'sidecar_unavailable',
  'sidecar_busy',
  'insecure_transport',
  'no_recovery_key',
  'recovery_key_unreadable',
  'recovery_required',
  'no_fabric',
  'sidecar_error',
  'internal',
] as const;
const RESTORE_REFUSALS = [
  'key_required',
  'wrong_key',
  'corrupt',
  'truncated',
  'incompatible_format',
  'incompatible_schema',
  'incompatible_migration',
  'incompatible_version',
  'stage_failed',
  'insecure_transport',
  'sidecar_unavailable',
  'confirmation_required',
  'preflight_changed',
  'pre_restore_backup_failed',
  'validation_expired',
  'busy',
] as const;
const RESTORE_KINDS = ['plain', 'rollback', 'replacement'] as const;
const MISMATCHES = [
  'sidecar_uninitialized',
  'fabric_changed',
  'generation_behind',
  'generation_ahead',
  'storage_instance_changed',
  'sidecar_recovery_required',
] as const;
// Commissioning (ATT-1002). Closed sets and bounded IDs only: never a setup code, a sharing code, a certificate or any
// text the device or the sidecar sent. Finding types are the names of attestation findings (`PaaNotTrusted`, ...).
const SESSION_REF = { sessionRef: UUID_FIELD } as const;
const COMMISSIONING_STEPS = commissioningStepSchema.options;
/** The sidecar's failure codes, plus the two the plugin adds when it cannot agree with a successful sidecar. */
export const PLUGIN_FAILURE_CODES = ['needs_reconciliation', 'registry_failed'] as const;
const COMMISSIONING_FAILURES = [...commissioningFailureCodeSchema.options, ...PLUGIN_FAILURE_CODES];
const FINDINGS = { findings: { type: 'string', pattern: '[A-Za-z0-9_,]{0,512}', maxLength: 512 } } as const;
/** Why the plugin ended a session as `interrupted`. */
export const INTERRUPT_REASONS = ['sidecar_restart', 'connection_lost', 'timeout', 'plugin_restart'] as const;
export type InterruptReason = (typeof INTERRUPT_REASONS)[number];
const REMOVAL_STATES = ['unclaimed', 'claimed', 'detached', 'archived'] as const;
/** `registryUpdated: false`: the sidecar removed the node, but the plugin could not mark its record removed. */
const REMOVED_FROM_FABRIC = {
  ...NODE_REF,
  previousState: { type: 'string', oneOf: REMOVAL_STATES },
  ...GENERATION,
  registryUpdated: { type: 'boolean' },
} as const;
// Actuation History (ATT-1004): what the device itself reported, recorded as the system with where it came from.
// Never an Attraccess user who did not act; never telemetry. `category` separates security entries (actuations, lock
// errors and alarms, door state, command outcomes, administrators, gaps) from operational ones (health edges,
// reconciliation runs); `ota` is reserved for firmware updates.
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
export const HISTORY_CATEGORIES = ['security', 'operational', 'ota'] as const;
export const OBSERVATIONS = ['live', 'recovered'] as const;
export const RECONCILIATION_TRIGGERS = [
  'connect',
  'sidecar_restart',
  'missed_sequence',
  'subscription_reestablished',
  'node_restarted',
  'administrators_changed',
  'fabric_mismatch',
  'commissioned',
  'manual',
  'recovery',
] as const;
export type ReconciliationTrigger = (typeof RECONCILIATION_TRIGGERS)[number];
export const HEALTH_TRANSITIONS = ['unreachable', 'faulted', 'recovered'] as const;
const HEALTH_STATE_VALUES = [
  'reachable',
  'sleeping',
  'stale',
  'unreachable',
  'faulted',
  'detached',
  'unknown',
] as const;
const ENUM_VALUE = { type: 'number', integer: true, min: 0, max: 255 } as const;
const COUNT = { type: 'number', integer: true, min: 0 } as const;
const ISO_TIME = {
  type: 'string',
  pattern: '[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\\.[0-9]{1,3})?Z',
} as const;
const HISTORY_COMMON = {
  ...NODE_REF,
  endpointRef: UUID_FIELD,
  ...FABRIC_ID,
  ...NODE_ID,
  endpointId: { type: 'number', integer: true, min: 0, max: 65_534 },
  category: { type: 'string', oneOf: HISTORY_CATEGORIES },
  origin: { type: 'string', oneOf: ACTUATION_ORIGINS },
  observation: { type: 'string', oneOf: OBSERVATIONS },
  eventNumber: DECIMAL_ID_FIELD,
  /** When the device said it happened; absent for devices without a clock. */
  deviceTimestamp: ISO_TIME,
  /** Milliseconds since the device booted, for devices without a clock. */
  systemTimestampMs: COUNT,
  receivedAt: ISO_TIME,
  requestId: UUID_FIELD,
} as const;
const LOCK_FIELDS = {
  lockOperationType: ENUM_VALUE,
  operationSource: ENUM_VALUE,
  userIndex: COUNT,
  fabricIndex: ENUM_VALUE,
} as const;
const HISTORY_ACTIONS = [
  { action: 'matter.lock_operated', subjectTypes: ['matter.node'], details: { ...HISTORY_COMMON, ...LOCK_FIELDS } },
  {
    action: 'matter.lock_operation_failed',
    subjectTypes: ['matter.node'],
    details: { ...HISTORY_COMMON, ...LOCK_FIELDS, operationError: ENUM_VALUE },
  },
  { action: 'matter.lock_alarm', subjectTypes: ['matter.node'], details: { ...HISTORY_COMMON, alarm: ENUM_VALUE } },
  {
    action: 'matter.door_state_changed',
    subjectTypes: ['matter.node'],
    details: { ...HISTORY_COMMON, doorState: ENUM_VALUE },
  },
  {
    action: 'matter.lock_user_changed',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      lockDataType: ENUM_VALUE,
      dataOperationType: ENUM_VALUE,
      operationSource: ENUM_VALUE,
      userIndex: COUNT,
      fabricIndex: ENUM_VALUE,
    },
  },
  {
    action: 'matter.lock_state_changed',
    subjectTypes: ['matter.node'],
    details: { ...HISTORY_COMMON, lockState: ENUM_VALUE, previousLockState: ENUM_VALUE },
  },
  {
    action: 'matter.command_outcome',
    subjectTypes: ['matter.node'],
    details: {
      ...HISTORY_COMMON,
      // `requested` or the final result. `reported` and `failed` are entries written before ATT-1011.
      outcome: { type: 'string', oneOf: ['requested', ...COMMAND_RESULTS, 'reported', 'failed'] },
      reason: { type: 'string', oneOf: COMMAND_REASONS },
      failure: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      clusterId: { type: 'number', integer: true, min: 0 },
      commandId: { type: 'number', integer: true, min: 0 },
      correlationId: UUID_FIELD,
      profile: { type: 'string', oneOf: PROFILE_KEYS },
      command: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      confirmed: { type: 'boolean' },
      commandOrigin: { type: 'string', oneOf: ['direct', 'flow'] },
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
      ...HISTORY_COMMON,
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
      healthState: { type: 'string', oneOf: HEALTH_STATE_VALUES },
      previousHealthState: { type: 'string', oneOf: HEALTH_STATE_VALUES },
      reason: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
      fault: { type: 'string', pattern: '[A-Za-z0-9_,]{1,64}' },
    },
  },
  {
    action: 'matter.reconciliation_run',
    subjectTypes: ['matter.fabric'],
    details: {
      ...INITIATOR,
      category: { type: 'string', oneOf: HISTORY_CATEGORIES },
      trigger: { type: 'string', oneOf: RECONCILIATION_TRIGGERS },
      result: { type: 'string', oneOf: ['applied', 'skipped_unavailable', 'skipped_non_authoritative', 'failed'] },
      changeCount: COUNT,
      eventsRecovered: COUNT,
      gaps: COUNT,
      pending: COUNT,
    },
  },
  // Reserved for firmware updates (OTA); nothing records it yet.
  {
    action: 'matter.ota_update',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_REF,
      category: { type: 'string', oneOf: HISTORY_CATEGORIES },
      state: { type: 'string', oneOf: ['queued', 'transferring', 'applied', 'failed'] },
      targetSoftwareVersion: COUNT,
    },
  },
] as const;
const COMMISSIONING_ACTIONS = [
  {
    action: 'matter.commissioning_started',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_REF, attestationOverride: { type: 'boolean' } },
  },
  {
    action: 'matter.commissioning_failed',
    subjectTypes: ['matter.commissioning_session'],
    details: {
      ...SESSION_REF,
      failure: { type: 'string', oneOf: COMMISSIONING_FAILURES },
      step: { type: 'string', oneOf: COMMISSIONING_STEPS },
      ...FINDINGS,
      existingNodeId: DECIMAL_ID_FIELD,
    },
  },
  {
    action: 'matter.commissioning_interrupted',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_REF, reason: { type: 'string', oneOf: INTERRUPT_REASONS } },
  },
  { action: 'matter.commissioning_cancelled', subjectTypes: ['matter.commissioning_session'], details: SESSION_REF },
  {
    // The dangerous development override: the attempt went on although attestation failed.
    action: 'matter.commissioning_attestation_overridden',
    subjectTypes: ['matter.commissioning_session'],
    details: { ...SESSION_REF, ...FINDINGS },
  },
  {
    action: 'matter.node_commissioned',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_REF,
      ...FABRIC_ID,
      ...NODE_ID,
      ...SESSION_REF,
      attestation: { type: 'string', oneOf: ['verified', 'overridden'] },
      // The warning- and info-level finding types a verified attestation still reported.
      ...FINDINGS,
    },
  },
  {
    action: 'matter.commissioning_finished',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_REF,
      ...SESSION_REF,
      nameSet: { type: 'boolean' },
      locationSet: { type: 'boolean' },
      endpointNames: { type: 'number', integer: true, min: 0, max: 256 },
    },
  },
  {
    action: 'matter.node_removed_from_fabric',
    subjectTypes: ['matter.node'],
    details: REMOVED_FROM_FABRIC,
  },
  {
    action: 'matter.node_force_removed_from_fabric',
    subjectTypes: ['matter.node'],
    details: REMOVED_FROM_FABRIC,
  },
  {
    action: 'matter.node_removal_failed',
    subjectTypes: ['matter.node'],
    details: {
      ...NODE_REF,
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
    details: { ...NODE_REF, timeoutSec: { type: 'number', integer: true, min: 180, max: 900 } },
  },
  {
    action: 'matter.node_share_revoked',
    subjectTypes: ['matter.node'],
    details: { ...NODE_REF, closed: { type: 'boolean' } },
  },
  { action: 'matter.node_share_expired', subjectTypes: ['matter.node'], details: NODE_REF },
] as const satisfies PluginAuditDomainDeclaration['actions'];

const METADATA_FLAGS = {
  displayNameChanged: { type: 'boolean' },
  descriptionChanged: { type: 'boolean' },
  locationChanged: { type: 'boolean' },
} as const;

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
    // Device model (ATT-996). Subject IDs are numeric (a host rule), so the plugin UUID travels in `nodeRef` /
    // `endpointRef` / `fabricRef`. Details are bounded IDs, enums and flags: never device free text.
    {
      action: 'matter.node_quarantined',
      subjectTypes: ['matter.node'],
      details: { ...NODE_REF, ...FABRIC_ID, ...NODE_ID, ...INITIATOR },
    },
    {
      action: 'matter.node_detached',
      subjectTypes: ['matter.node'],
      details: {
        ...NODE_REF,
        ...FABRIC_ID,
        ...NODE_ID,
        reason: { type: 'string', oneOf: DETACHED_REASONS },
        ...INITIATOR,
      },
    },
    {
      action: 'matter.node_reattached',
      subjectTypes: ['matter.node'],
      details: {
        ...NODE_REF,
        ...FABRIC_ID,
        ...NODE_ID,
        resultingState: { type: 'string', oneOf: ['claimed', 'unclaimed'] },
        ...INITIATOR,
      },
    },
    {
      action: 'matter.node_claimed',
      subjectTypes: ['matter.node'],
      details: { ...NODE_REF, nameSet: { type: 'boolean' } },
    },
    {
      action: 'matter.node_relinked',
      subjectTypes: ['matter.node'],
      details: {
        ...NODE_REF,
        sourceNodeRef: UUID_FIELD,
        identityMismatchConfirmed: { type: 'boolean' },
      },
    },
    {
      action: 'matter.node_repaired',
      subjectTypes: ['matter.node'],
      details: { ...NODE_REF, reattached: { type: 'boolean' } },
    },
    {
      action: 'matter.node_archived',
      subjectTypes: ['matter.node'],
      details: { ...NODE_REF, previousState: { type: 'string', oneOf: ['detached', 'unclaimed'] } },
    },
    { action: 'matter.node_restored', subjectTypes: ['matter.node'], details: { ...NODE_REF } },
    {
      action: 'matter.node_force_removed',
      subjectTypes: ['matter.node'],
      details: {
        ...NODE_REF,
        previousState: { type: 'string', oneOf: ['unclaimed', 'claimed', 'detached', 'archived'] },
      },
    },
    {
      action: 'matter.node_metadata_updated',
      subjectTypes: ['matter.node'],
      details: { ...NODE_REF, ...METADATA_FLAGS },
    },
    {
      action: 'matter.endpoint_metadata_updated',
      subjectTypes: ['matter.endpoint'],
      details: {
        endpointRef: UUID_FIELD,
        endpointId: { type: 'number', integer: true, min: 0, max: 65534 },
        ...METADATA_FLAGS,
      },
    },
    {
      action: 'matter.fabric_mismatch_detected',
      subjectTypes: ['matter.fabric'],
      details: {
        fabricRef: UUID_FIELD,
        previousFabricId: DECIMAL_ID_FIELD,
        detachedNodes: { type: 'number', integer: true, min: 0 },
        quarantinedNodes: { type: 'number', integer: true, min: 0 },
        ...INITIATOR,
      },
    },
    // Fabric persistence and encrypted backups (ATT-998). Fabric ID and key ID are public identifiers; recovery keys,
    // backup contents and the sidecar's secrets never appear. A backup by the plugin itself is recorded with the
    // system principal. A restore's entries share its validation ID as their operation ID.
    {
      action: 'matter.fabric_created',
      subjectTypes: ['matter.fabric'],
      details: { fabricRef: UUID_FIELD, ...FABRIC_ID, recoveryKeyCreated: { type: 'boolean' } },
    },
    {
      action: 'matter.recovery_key_generated',
      subjectTypes: ['matter.recovery_key'],
      // `source: 'restore'`: the key a disaster-recovery restore was made with, kept on an installation without one.
      details: { ...KEY_ID_FIELD, source: { type: 'string', oneOf: ['restore'] } },
    },
    { action: 'matter.recovery_key_acknowledged', subjectTypes: ['matter.recovery_key'], details: KEY_ID_FIELD },
    {
      action: 'matter.recovery_key_rotated',
      subjectTypes: ['matter.recovery_key'],
      details: { ...KEY_ID_FIELD, previousKeyId: KEY_ID_FIELD.keyId },
    },
    {
      action: 'matter.backup_succeeded',
      subjectTypes: ['matter.backup'],
      details: {
        ...BACKUP_REF,
        trigger: { type: 'string', oneOf: BACKUP_TRIGGERS },
        ...GENERATION,
        system: { type: 'boolean' },
      },
    },
    {
      action: 'matter.backup_failed',
      subjectTypes: ['matter.backup'],
      details: {
        ...BACKUP_REF,
        trigger: { type: 'string', oneOf: BACKUP_TRIGGERS },
        reason: { type: 'string', oneOf: BACKUP_FAILURES },
        system: { type: 'boolean' },
      },
    },
    {
      action: 'matter.restore_validated',
      subjectTypes: ['matter.backup'],
      details: { ...BACKUP_REF, ...GENERATION, kind: { type: 'string', oneOf: RESTORE_KINDS } },
    },
    {
      action: 'matter.restore_refused',
      subjectTypes: ['matter.backup'],
      details: { ...BACKUP_REF, reason: { type: 'string', oneOf: RESTORE_REFUSALS } },
    },
    {
      action: 'matter.restore_confirmed',
      subjectTypes: ['matter.backup'],
      details: {
        ...BACKUP_REF,
        kind: { type: 'string', oneOf: RESTORE_KINDS },
        typedConfirmation: { type: 'boolean' },
        preRestoreBackup: { type: 'boolean' },
      },
    },
    {
      action: 'matter.restore_succeeded',
      subjectTypes: ['matter.backup'],
      details: { ...BACKUP_REF, ...GENERATION },
    },
    // The encrypted file left the installation (ATT-1003). Never its content.
    { action: 'matter.backup_downloaded', subjectTypes: ['matter.backup'], details: { ...BACKUP_REF, ...GENERATION } },
    { action: 'matter.restore_cancelled', subjectTypes: ['matter.backup'], details: BACKUP_REF },
    { action: 'matter.restore_failed', subjectTypes: ['matter.backup'], details: BACKUP_REF },
    { action: 'matter.restore_rolled_back', subjectTypes: ['matter.backup'], details: BACKUP_REF },
    {
      action: 'matter.fabric_recovery_required',
      subjectTypes: ['matter.fabric'],
      details: { fabricRef: UUID_FIELD, mismatch: { type: 'string', oneOf: MISMATCHES } },
    },
    {
      action: 'matter.recovery_action_chosen',
      subjectTypes: ['matter.fabric'],
      details: { fabricRef: UUID_FIELD, choice: { type: 'string', oneOf: ['accept_sidecar', 'start_new', 'restore'] } },
    },
    ...COMMISSIONING_ACTIONS,
    ...HISTORY_ACTIONS,
  ],
};
