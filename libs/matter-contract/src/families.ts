import { z } from 'zod';
import { WIRE_VERSION } from './constants';
import {
  clusterIdSchema,
  deadlineSchema,
  deviceTypeIdSchema,
  endpointIdSchema,
  matterId64Schema,
  outcomeSchema,
  timestampSchema,
  uuidSchema,
} from './primitives';

export const fabricStateSchema = z.enum(['uninitialized', 'initialized']);
const sha256HexSchema = z.string().regex(/^[0-9a-f]{64}$/);

// --- health / version -------------------------------------------------------------------------

export const liveResponseSchema = z.strictObject({ status: z.literal('live') });
export const readyResponseSchema = z.strictObject({
  status: z.enum(['ready', 'starting', 'draining']),
  checks: z.strictObject({
    configuration: z.boolean(),
    matterPlatform: z.boolean(),
    transport: z.boolean(),
    /** A plugin has attached its storage. Without it the sidecar runs no Matter networking and is not ready. */
    storage: z.boolean(),
    shuttingDown: z.boolean(),
  }),
});
export const versionResponseSchema = z.strictObject({
  build: z.strictObject({ version: z.string(), commit: z.string() }),
  sidecar: z.string(),
  matterJs: z.string(),
  wireVersion: z.literal(WIRE_VERSION),
});

// --- fabric -----------------------------------------------------------------------------------

/** Public fabric facts only. Keys, the IPK and certificate private material never appear in any response. */
export const fabricStatusSchema = z.strictObject({
  state: fabricStateSchema,
  fabricId: matterId64Schema.nullable(),
  /** SHA-256 of the root CA certificate, which is public. */
  rootCertFingerprint: sha256HexSchema.nullable(),
});
/** Payload of the `fabric.changed` event: a fabric was created, or a node joined or left it. */
export const fabricChangedPayloadSchema = z.strictObject({
  state: fabricStateSchema,
  fabricId: matterId64Schema.nullable(),
});
export const fabricCreateRequestSchema = z.strictObject({
  label: z.string().min(1).max(32),
  deadlineMs: deadlineSchema.optional(),
});

// --- commissioning ----------------------------------------------------------------------------

export const commissioningStepSchema = z.enum([
  'discovering',
  'pase',
  'reading_device',
  'attestation',
  'adding_fabric',
  /** Not used for devices already on an IP network; reserved for Thread. */
  'network_setup',
  'case',
  'interrogating',
  'completed',
]);
export const commissioningFailureCodeSchema = z.enum([
  'invalid_code',
  'device_not_found',
  /** The passcode was wrong, or the device refused the pairing. */
  'pase_failed',
  'attestation_failed',
  'already_commissioned',
  'fabric_full',
  'case_failed',
  'timeout',
  'cancelled',
  'interrupted',
  'internal',
]);
/** The name of an attestation finding (for example `PaaNotTrusted`). A type only: never certificate content. */
export const attestationFindingTypeSchema = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,63}$/);
export const commissioningFailureSchema = z.strictObject({
  code: commissioningFailureCodeSchema,
  /** Present for `attestation_failed`. */
  attestationFindings: z.array(attestationFindingTypeSchema).max(32).optional(),
  /** Present for `already_commissioned`: the node the device already is in this fabric. */
  existingNodeId: matterId64Schema.optional(),
});
export type CommissioningFailure = z.infer<typeof commissioningFailureSchema>;

/** The setup code is a secret. It appears only in requests, never in responses, events or logs. */
export const commissioningRequestSchema = z.strictObject({
  /** An 11- or 21-digit manual code, or a QR payload (`MT:` and at most 512 base38 characters, as the plugin caps it). */
  setupCode: z.string().regex(/^[0-9]{11}$|^[0-9]{21}$|^MT:[A-Z0-9.-]{10,512}$/),
  /**
   * A new session that proceeds although attestation fails. Refused with `attestation_override_disabled` unless the
   * sidecar runs with `MATTER_SIDECAR_ALLOW_ATTESTATION_OVERRIDE=true`.
   */
  attestationOverride: z.strictObject({ confirmed: z.literal(true) }).optional(),
  deadlineMs: deadlineSchema.optional(),
});
export const commissioningSessionSchema = z.strictObject({
  sessionId: uuidSchema,
  state: z.enum(['pending', 'running', 'succeeded', 'failed']),
  step: commissioningStepSchema.nullable(),
  nodeId: matterId64Schema.nullable(),
  outcome: outcomeSchema,
  /** Set when `state` is `failed`. */
  failure: commissioningFailureSchema.nullable(),
  /** The attestation result so far: finding types only. `overridden` means a failure was accepted by an override. */
  attestation: z
    .strictObject({
      status: z.enum(['verified', 'failed', 'overridden']),
      findings: z.array(attestationFindingTypeSchema).max(32),
    })
    .nullable(),
  /** Whether this sidecar offers the attestation override at all. */
  attestationOverrideAllowed: z.boolean(),
  startedAt: timestampSchema,
  updatedAt: timestampSchema,
  finishedAt: timestampSchema.nullable(),
});
export type CommissioningSession = z.infer<typeof commissioningSessionSchema>;

/** Payload of the `commissioning.progress` event. Carries no setup code and no certificate content. */
export const commissioningProgressPayloadSchema = z.strictObject({
  sessionId: uuidSchema,
  step: commissioningStepSchema.nullable(),
  state: z.enum(['pending', 'running', 'succeeded', 'failed']),
  nodeId: matterId64Schema.nullable(),
  failure: commissioningFailureSchema.nullable(),
});
export type CommissioningProgressPayload = z.infer<typeof commissioningProgressPayloadSchema>;

// --- removal and sharing ----------------------------------------------------------------------

/**
 * `force: false` sends RemoveFabric for the Attraccess fabric to the reachable device, then forgets the node.
 * `force: true` only forgets the node on the sidecar and never contacts the device.
 */
export const nodeRemoveRequestSchema = z.strictObject({ force: z.boolean(), deadlineMs: deadlineSchema.optional() });
export const nodeRemoveResultSchema = z.strictObject({
  nodeId: matterId64Schema,
  /** `removed_from_fabric`: the device confirmed. `forgotten`: forced, the device was not contacted. */
  result: z.enum(['removed_from_fabric', 'forgotten']),
});

export const SHARE_WINDOW_MIN_SEC = 180;
export const SHARE_WINDOW_MAX_SEC = 900;
export const shareOpenRequestSchema = z.strictObject({
  timeoutSec: z.int().min(SHARE_WINDOW_MIN_SEC).max(SHARE_WINDOW_MAX_SEC).default(SHARE_WINDOW_MIN_SEC),
  deadlineMs: deadlineSchema.optional(),
});
/** The codes are secrets that open the window for anyone who has them: returned once, never stored or logged. */
export const shareWindowSchema = z.strictObject({
  nodeId: matterId64Schema,
  manualCode: z.string().regex(/^[0-9]{11}$|^[0-9]{21}$/),
  qrCode: z.string().regex(/^MT:[A-Z0-9.-]{10,}$/),
  expiresAt: timestampSchema,
});
export const shareCloseRequestSchema = z.strictObject({ deadlineMs: deadlineSchema.optional() });
export const shareCloseResultSchema = z.strictObject({ nodeId: matterId64Schema, closed: z.boolean() });

// --- inventory --------------------------------------------------------------------------------

/**
 * Device types travel as `{deviceTypeId, revision}` pairs, so one list keeps each ID with its revision.
 * Matter device type revisions are uint16.
 */
export const deviceTypeSchema = z.strictObject({
  deviceTypeId: deviceTypeIdSchema,
  revision: z.int().min(0).max(0xffff),
});
export const clusterRoleSchema = z.enum(['server', 'client']);
export const endpointClusterSchema = z.strictObject({
  clusterId: clusterIdSchema,
  role: clusterRoleSchema,
  revision: z.int().min(0).max(0xffff).nullable(),
  featureMap: z.int().min(0).max(0xffff_ffff).nullable(),
  attributeIds: z.array(clusterIdSchema).max(512),
  acceptedCommandIds: z.array(clusterIdSchema).max(256),
});
/**
 * Matter limits NodeLabel (Basic Information and Bridged Device Basic Information) to 32 bytes of UTF-8, not 32
 * characters: an umlaut takes two bytes. Devices refuse a longer name with CONSTRAINT_ERROR.
 */
export const MAX_NODE_LABEL_BYTES = 32;
const utf8 = new TextEncoder();
/** The length of `text` in UTF-8 bytes, as Matter counts a char_string. Works in the browser and in Node. */
export function utf8Length(text: string): number {
  return utf8.encode(text).length;
}
/** A NodeLabel to write: at most {@link MAX_NODE_LABEL_BYTES} bytes of UTF-8. */
export const nodeLabelSchema = z
  .string()
  .max(MAX_NODE_LABEL_BYTES)
  .refine((label) => utf8Length(label) <= MAX_NODE_LABEL_BYTES, {
    message: `A name has at most ${MAX_NODE_LABEL_BYTES} bytes; umlauts and other non-ASCII letters count as two or more.`,
  });
/** One entry of the Fixed Label or User Label cluster of an endpoint. */
export const endpointLabelSchema = z.strictObject({ label: z.string().max(16), value: z.string().max(16) });

/** Basic information a bridge reports about the device behind one of its endpoints. */
export const bridgedInfoSchema = z.strictObject({
  uniqueId: z.string().max(32).nullable(),
  nodeLabel: z.string().max(32).nullable(),
  vendorName: z.string().max(32).nullable(),
  productName: z.string().max(32).nullable(),
  serialNumber: z.string().max(32).nullable(),
  reachable: z.boolean().nullable(),
});
export const endpointSchema = z.strictObject({
  endpointId: endpointIdSchema,
  parentEndpointId: endpointIdSchema.nullable(),
  deviceTypes: z.array(deviceTypeSchema).max(32),
  clusters: z.array(endpointClusterSchema).max(128),
  /** Present only for endpoints a bridge exposes. */
  bridged: bridgedInfoSchema.nullable(),
  /**
   * The endpoint's own name: the NodeLabel (root endpoint or bridged device), otherwise its first User or Fixed Label
   * value. Null when the device names nothing.
   */
  label: z.string().max(32).nullable().default(null),
  /** Whether the endpoint has a NodeLabel attribute that can be written. */
  labelWritable: z.boolean().default(false),
  /** The Fixed Label and User Label entries of the endpoint. */
  labels: z.array(endpointLabelSchema).max(32).default([]),
});
export const attestationStatusSchema = z.enum(['verified', 'unverified', 'failed', 'unknown']);
/** Another administrator of the device: a fabric the device is joined to. */
export const administratorSchema = z.strictObject({
  fabricIndex: z.int().min(1).max(254),
  vendorId: z.int().min(0).max(0xffff).nullable(),
  fabricLabel: z.string().max(32).nullable(),
  /** True for the Attraccess fabric itself. */
  isOwn: z.boolean(),
});
export const nodeSchema = z.strictObject({
  nodeId: matterId64Schema,
  reachable: z.boolean(),
  vendorId: z.int().min(0).max(0xffff).nullable(),
  productId: z.int().min(0).max(0xffff).nullable(),
  vendorName: z.string().max(32).nullable(),
  productName: z.string().max(32).nullable(),
  serialNumber: z.string().max(32).nullable(),
  uniqueId: z.string().max(32).nullable(),
  /** Basic Information NodeLabel: the device's name. Null while empty. */
  nodeLabel: z.string().max(32).nullable().default(null),
  labelWritable: z.boolean().default(false),
  hardwareVersion: z.int().min(0).max(0xffff).nullable(),
  softwareVersion: z.int().min(0).max(0xffff_ffff).nullable(),
  softwareVersionString: z.string().max(64).nullable(),
  attestation: z.strictObject({ status: attestationStatusSchema, checkedAt: timestampSchema.nullable() }),
  endpoints: z.array(endpointSchema).max(256),
  /** Every fabric the device is joined to, Attraccess's own included. */
  administrators: z.array(administratorSchema).max(254).default([]),
  /** When this inventory view was last confirmed by the device. */
  observedAt: timestampSchema.nullable(),
});
export const nodeListSchema = z.strictObject({
  /** The fabric the nodes belong to; null while the sidecar has no fabric. */
  fabricId: matterId64Schema.nullable(),
  nodes: z.array(nodeSchema).max(1_000),
});
export const nodeParamsSchema = z.strictObject({ nodeId: matterId64Schema });

// --- node labels ------------------------------------------------------------------------------

export const nodeLabelRequestSchema = z.strictObject({
  /** 0 writes Basic Information; a bridged endpoint writes its Bridged Device Basic Information. */
  endpointId: endpointIdSchema.default(0),
  label: nodeLabelSchema,
  deadlineMs: deadlineSchema.optional(),
});
export const nodeLabelResultSchema = z.strictObject({
  nodeId: matterId64Schema,
  endpointId: endpointIdSchema,
  label: nodeLabelSchema,
});

// --- device facts -----------------------------------------------------------------------------

/**
 * Who an observation is about, as the device described itself when the sidecar observed it. For a bridged endpoint
 * these are the bridged device's facts.
 */
export const deviceFactsSchema = z.strictObject({
  uniqueId: z.string().max(32).nullable(),
  nodeLabel: z.string().max(32).nullable(),
  vendorName: z.string().max(32).nullable(),
  productName: z.string().max(32).nullable(),
  serialNumber: z.string().max(32).nullable(),
});
export type DeviceFacts = z.infer<typeof deviceFactsSchema>;

// --- commands ---------------------------------------------------------------------------------

export const commandRequestSchema = z.strictObject({
  /** Idempotency key. An ambiguous command is never retried automatically with a new one. */
  requestId: uuidSchema,
  endpointId: endpointIdSchema,
  clusterId: clusterIdSchema,
  commandId: clusterIdSchema,
  payload: z.record(z.string(), z.unknown()).default({}),
  /**
   * Send the invoke as a timed interaction. The sidecar already does for a command whose definition requires it (such
   * as DoorLock Lock, Unlock and UnboltDoor); `true` forces it for any other.
   */
  timed: z.boolean().optional(),
  deadlineMs: deadlineSchema.optional(),
});
export type CommandRequest = z.input<typeof commandRequestSchema>;
/** `failureCode` of a command that was provably never sent to the device. */
export const COMMAND_NOT_SENT = 'not_sent';
/**
 * Requested, accepted and reported outcomes stay distinct. `accepted` is protocol acceptance (the device answered the
 * invoke with SUCCESS), never physical completion. `uncertain` means the invoke may have reached the device and no
 * answer is known: it is never retried.
 */
export const commandResultSchema = z.strictObject({
  requestId: uuidSchema,
  outcome: outcomeSchema,
  acceptedAt: timestampSchema.nullable(),
  reportedAt: timestampSchema.nullable(),
  /** Set when `outcome` is `failed`: the device's status (`UNSUPPORTED_COMMAND`, `BUSY`, ...) or `not_sent`. */
  failureCode: z.string().min(1).max(64).optional(),
});
export type CommandResult = z.infer<typeof commandResultSchema>;

/**
 * Writes one attribute of a device. Physical like an invoke and answered the same way (`commandResultSchema`, and a
 * `command.outcome` event): `accepted` when the device answered SUCCESS, `failed` with the device's status
 * (`CONSTRAINT_ERROR`, `UNSUPPORTED_WRITE`, ...) or `not_sent`, `uncertain` when no answer is known. Never retried; a
 * repeated `requestId` answers with the known outcome and writes nothing.
 */
export const attributeWriteRequestSchema = z.strictObject({
  /** Idempotency key, shared with command invokes: one request ID names one invoke or one write. */
  requestId: uuidSchema,
  endpointId: endpointIdSchema,
  clusterId: clusterIdSchema,
  attributeId: clusterIdSchema,
  /** The value as JSON: a number, boolean, string, null, or a plain object or array for structs, bitmaps and lists. */
  value: z.union([
    z.string().max(1_024),
    z.number(),
    z.boolean(),
    z.null(),
    z.array(z.unknown()).max(64),
    z.record(z.string(), z.unknown()),
  ]),
  /** Send the write as a timed interaction. The sidecar already does for an attribute that requires it. */
  timed: z.boolean().optional(),
  deadlineMs: deadlineSchema.optional(),
});
export type AttributeWriteRequest = z.input<typeof attributeWriteRequestSchema>;

// --- subscriptions ----------------------------------------------------------------------------

export const subscriptionRequestSchema = z
  .strictObject({
    nodeId: matterId64Schema,
    endpointId: endpointIdSchema.optional(),
    clusterId: clusterIdSchema.optional(),
    minIntervalSec: z.int().min(0).max(3_600),
    maxIntervalSec: z.int().min(1).max(3_600),
  })
  .refine((value) => value.minIntervalSec <= value.maxIntervalSec, {
    message: 'minIntervalSec must not exceed maxIntervalSec',
    path: ['minIntervalSec'],
  });
export const subscriptionSchema = z.strictObject({
  subscriptionId: uuidSchema,
  nodeId: matterId64Schema,
  state: z.enum(['active', 'closed']),
});
export const subscriptionParamsSchema = z.strictObject({ subscriptionId: uuidSchema });

/**
 * The sidecar subscribes to every commissioned node itself (all attributes plus urgent events) and re-establishes the
 * subscription after a loss. `subscriptions.create` and `subscriptions.delete` stay unsupported: the plugin reads the
 * managed subscriptions' health instead.
 */
export const connectionStateSchema = z.enum(['connected', 'reconnecting', 'disconnected', 'discovering']);
/** Why the health last changed. A code only. */
export const healthReasonSchema = z.enum([
  'subscription_established',
  'subscription_lost',
  'subscription_alive',
  'connected',
  'reconnecting',
  'disconnected',
  'discovery_pending',
  'check_in_missed',
  'checked_in',
  'peer_left',
  'node_restarted',
  'unknown',
]);
/** Intermittently connected device (ICD) facts: they decide how long silence is normal. */
export const icdFactsSchema = z.strictObject({
  /** `lit`: long idle time, the device may sleep for hours and checks in. `sit`: short idle time. */
  operatingMode: z.enum(['sit', 'lit']).nullable(),
  idleModeDurationSec: z.int().min(0).max(0xffff_ffff).nullable(),
  /**
   * How long a LIT device may go between check-ins when nobody answers them (`MaximumCheckInBackoff`, at least the idle
   * mode duration). Absent from devices and sidecars that do not report it.
   */
  maximumCheckInBackoffSec: z.int().min(0).max(0xffff_ffff).nullable().optional(),
  activeModeDurationMs: z.int().min(0).max(0xffff_ffff).nullable(),
  /** The controller is registered for check-in messages. */
  checkInRegistered: z.boolean(),
  /** Session parameters the device reported: how often it polls while idle and while active. */
  sessionIdleIntervalMs: z.int().min(0).max(0xffff_ffff).nullable(),
  sessionActiveIntervalMs: z.int().min(0).max(0xffff_ffff).nullable(),
});
export type IcdFacts = z.infer<typeof icdFactsSchema>;
/**
 * The health the sidecar derives from subscriptions, ICD facts and check-ins. `sleeping` is an intermittently connected
 * device inside its expected silence, not an offline one; `stale` a connected device that should have reported by now.
 */
export const deviceHealthStateSchema = z.enum(['reachable', 'sleeping', 'stale', 'unreachable', 'faulted', 'unknown']);
export type DeviceHealthState = z.infer<typeof deviceHealthStateSchema>;
/** A fault the device raised (lock alarm, jammed door) that keeps the node faulted until it clears. */
export const deviceFaultSchema = z.enum(['lock_jammed', 'door_jammed']);

/**
 * Health of one node and of the managed subscription to it. Also the payload of the `subscription.report` event, which
 * the sidecar publishes on every change of the subscription and of the derived state.
 */
export const nodeHealthSchema = z.strictObject({
  fabricId: matterId64Schema,
  nodeId: matterId64Schema,
  connectionState: connectionStateSchema,
  subscriptionActive: z.boolean(),
  /** The negotiated maximum report interval while a subscription is active. */
  maxIntervalSec: z.int().min(1).max(0xffff).nullable(),
  /** The device may sleep: an ICD, a sleepy Thread end device or a battery device. */
  intermittent: z.boolean(),
  icd: icdFactsSchema.nullable(),
  /** The last data report (attribute or event) the subscription delivered. */
  lastReportAt: timestampSchema.nullable(),
  /** The last sign of life: a report, an empty keep-alive report or a check-in. */
  lastAliveAt: timestampSchema.nullable(),
  /** The highest event number the sidecar has seen from the node. */
  maxEventNumber: matterId64Schema.nullable(),
  reason: healthReasonSchema,
  changedAt: timestampSchema,
  state: deviceHealthStateSchema,
  stateSince: timestampSchema,
  fault: deviceFaultSchema.nullable(),
  device: deviceFactsSchema.optional(),
});
export type NodeHealth = z.infer<typeof nodeHealthSchema>;
export const subscriptionStatusListSchema = z.strictObject({
  /** The sidecar manages the subscriptions; consumers do not create their own. */
  managed: z.literal(true),
  fabricId: matterId64Schema.nullable(),
  nodes: z.array(nodeHealthSchema).max(1_000),
});

/** A bounded JSON attribute value: structured values (lists, structs) stay bounded. */
export const attributeValueSchema = z.union([
  z.string().max(1_024),
  z.number(),
  z.boolean(),
  z.null(),
  z.array(z.unknown()).max(64),
  z.record(z.string(), z.unknown()),
]);
export const attributeSnapshotSchema = z.strictObject({
  endpointId: endpointIdSchema,
  clusterId: clusterIdSchema,
  attributeId: clusterIdSchema,
  value: attributeValueSchema,
});
export const MAX_SNAPSHOT_ATTRIBUTES = 2_000;
/** The values the sidecar holds for one node right now, from its subscription cache. */
export const nodeStateSnapshotSchema = z.strictObject({
  fabricId: matterId64Schema,
  nodeId: matterId64Schema,
  health: nodeHealthSchema,
  /** The profile clusters only (on/off, level, sensors, door lock, power source, administrators). */
  attributes: z.array(attributeSnapshotSchema).max(MAX_SNAPSHOT_ATTRIBUTES),
  /** True when the node had more values than fit. */
  truncated: z.boolean(),
  /** When the sidecar took the snapshot. Values were current at the node's `lastReportAt`. */
  takenAt: timestampSchema,
});
export type NodeStateSnapshot = z.infer<typeof nodeStateSnapshotSchema>;
export const nodeStateListSchema = z.strictObject({
  fabricId: matterId64Schema.nullable(),
  nodes: z.array(nodeStateSnapshotSchema).max(1_000),
});

export const eventPrioritySchema = z.enum(['debug', 'info', 'critical']);
/** One Matter event of one node. Stable identity: (fabricId, nodeId, eventNumber). */
export const deviceEventPayloadSchema = z.strictObject({
  fabricId: matterId64Schema,
  nodeId: matterId64Schema,
  endpointId: endpointIdSchema,
  clusterId: clusterIdSchema,
  eventId: clusterIdSchema,
  /** Monotonic per node and preserved across restarts of the device. A decimal string: it is 64 bits. */
  eventNumber: matterId64Schema,
  priority: eventPrioritySchema,
  /** Wall-clock time the device stamped, when it has one. */
  deviceTimestamp: timestampSchema.nullable(),
  /** Milliseconds since the device booted, for devices without a clock. */
  systemTimestampMs: z.int().min(0).nullable(),
  /** When the sidecar received the event. */
  receivedAt: timestampSchema,
  /** The event's fields, JSON-normalised: 64-bit numbers as decimal strings, bytes as hex. Null when too large. */
  data: z.record(z.string(), z.unknown()).nullable(),
  /** `subscription`: delivered live. `read`: recovered by an explicit read from `eventMin`. */
  source: z.enum(['subscription', 'read']),
  /** Delivered by the initial report of a new subscription, not observed as it happened. */
  priming: z.literal(true).optional(),
  device: deviceFactsSchema.optional(),
});
export type DeviceEventPayload = z.infer<typeof deviceEventPayloadSchema>;

export const MAX_EVENT_READ_EVENTS = 500;
export const eventReadRequestSchema = z.strictObject({
  /** The first event number to read; the device returns every event it still holds from there. */
  eventMin: matterId64Schema,
  deadlineMs: deadlineSchema.optional(),
});
/**
 * `complete`: every event the device still holds from `eventMin` on. `truncated`: the device no longer holds the oldest
 * ones (the first returned number is above `eventMin`); the range in between is lost. `hasMore` is separate: the answer
 * hit `MAX_EVENT_READ_EVENTS` and the rest follows on a read from `newestEventNumber + 1`. `unavailable`: nothing could
 * be read now; `reason` tells why.
 */
export const eventReadResultSchema = z.strictObject({
  fabricId: matterId64Schema,
  nodeId: matterId64Schema,
  status: z.enum(['complete', 'truncated', 'unavailable']),
  reason: z.enum(['asleep', 'unreachable', 'timeout', 'busy']).nullable(),
  eventMin: matterId64Schema,
  /** The lowest event number the device returned; above `eventMin` when the device lost older ones. */
  oldestEventNumber: matterId64Schema.nullable(),
  newestEventNumber: matterId64Schema.nullable(),
  /** More events follow `newestEventNumber`: read again from there. */
  hasMore: z.boolean(),
  events: z.array(deviceEventPayloadSchema).max(MAX_EVENT_READ_EVENTS),
});
export type EventReadResult = z.infer<typeof eventReadResultSchema>;

// --- attribute reads --------------------------------------------------------------------------

export const MAX_READ_ATTRIBUTES = 16;
export const attributeAddressSchema = z.strictObject({ clusterId: clusterIdSchema, attributeId: clusterIdSchema });
/** A fresh read of attributes from the device itself, never from the subscription cache. Non-physical. */
export const attributeReadRequestSchema = z.strictObject({
  endpointId: endpointIdSchema,
  attributes: z.array(attributeAddressSchema).min(1).max(MAX_READ_ATTRIBUTES),
  deadlineMs: deadlineSchema.optional(),
});
export const attributeReadResultSchema = z.strictObject({
  fabricId: matterId64Schema,
  nodeId: matterId64Schema,
  endpointId: endpointIdSchema,
  observedAt: timestampSchema,
  /** The values the device returned. A requested attribute that is missing here could not be read. */
  values: z.array(attributeAddressSchema.extend({ value: attributeValueSchema })).max(MAX_READ_ATTRIBUTES),
});
export type AttributeReadResult = z.infer<typeof attributeReadResultSchema>;

// --- thread -----------------------------------------------------------------------------------

/** The Thread dataset is network key material. It appears only in requests. */
export const threadDatasetRequestSchema = z.strictObject({
  activeDataset: z.string().regex(/^[0-9a-fA-F]{2,508}$/),
});
export const threadNetworkSchema = z.strictObject({
  configured: z.boolean(),
  networkName: z.string().max(16).nullable(),
});

// --- ota --------------------------------------------------------------------------------------

export const otaRequestSchema = z.strictObject({
  nodeId: matterId64Schema,
  targetSoftwareVersion: z.int().min(0).max(0xffff_ffff),
  deadlineMs: deadlineSchema.optional(),
});
export const otaUpdateSchema = z.strictObject({
  updateId: uuidSchema,
  nodeId: matterId64Schema,
  state: z.enum(['queued', 'transferring', 'applied', 'failed']),
  outcome: outcomeSchema,
});
export const otaParamsSchema = z.strictObject({ updateId: uuidSchema });

export const sessionParamsSchema = z.strictObject({ sessionId: uuidSchema });
