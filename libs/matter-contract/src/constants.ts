/** The one and only wire-protocol version. There is no previous-version support. */
export const WIRE_VERSION = 1;
/** Event envelope schema version. */
export const EVENT_SCHEMA_VERSION = 1;

export const MAX_MESSAGE_BYTES = 1024 * 1024;
/**
 * Own response limit of the node state snapshots: a fleet of nodes with up to `MAX_SNAPSHOT_ATTRIBUTES` values each
 * exceeds `MAX_MESSAGE_BYTES`.
 */
export const MAX_STATE_SNAPSHOT_BYTES = 64 * 1024 * 1024;
export const DEFAULT_REQUEST_DEADLINE_MS = 10_000;
export const MAX_REQUEST_DEADLINE_MS = 60_000;
export const DEFAULT_SHUTDOWN_GRACE_MS = 5_000;
export const DEFAULT_REPLAY_MAX_EVENTS = 1_000;
export const DEFAULT_REPLAY_MAX_AGE_MS = 5 * 60_000;
/** Own message limit of the storage channel: one `values` answer or one transaction can exceed `MAX_MESSAGE_BYTES`. */
export const MAX_STORAGE_MESSAGE_BYTES = 16 * 1024 * 1024;
/** How long the sidecar waits for the plugin to answer one storage request before it drops the channel. */
export const STORAGE_REQUEST_TIMEOUT_MS = 10_000;

export const FEATURE_FAMILIES = [
  'health',
  'fabric',
  'commissioning',
  'inventory',
  'commands',
  'subscriptions',
  'thread',
  'ota',
] as const;
export type FeatureFamily = (typeof FEATURE_FAMILIES)[number];
