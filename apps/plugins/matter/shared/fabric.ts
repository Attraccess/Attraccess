// The fabric status and commissioning readiness of the fabric REST API, shared by backend/fabric and the plugin frontend.

/**
 * The plugin's storage attachment to the sidecar. Matter runs only while it is `attached`; `detached` and `attaching`
 * pause it for now. `owned_elsewhere`: another Attraccess instance holds the sidecar's storage. `insecure_transport`:
 * plain HTTP to another machine, over which the fabric secrets are never sent. `failed`: Matter could not start from the
 * storage.
 */
export const STORAGE_STATES = [
  'detached',
  'attaching',
  'attached',
  'owned_elsewhere',
  'insecure_transport',
  'failed',
] as const;
export type StorageState = (typeof STORAGE_STATES)[number];

/** `GET /api/matter/fabric`: the sidecar's fabric as it is now (`unknown` while it cannot say), and the storage. */
export interface FabricStatus {
  /** Whether the plugin is connected to the sidecar. */
  connected: boolean;
  storage: StorageState;
  fabric: {
    state: 'uninitialized' | 'initialized' | 'unknown';
    fabricId: string | null;
    rootCertFingerprint: string | null;
  };
  canCreateFabric: boolean;
}

export const READINESS_STATES = ['not_connected', 'unreachable', 'no_fabric', 'ready'] as const;
export type ReadinessState = (typeof READINESS_STATES)[number];

/**
 * `GET /api/matter/commissioning/readiness`: whether devices can be commissioned, for users who may commission but not
 * read the fabric status. Carries no fabric identifiers or fingerprints; `storage` says why the fabric is `unreachable`
 * when the storage is not attached.
 */
export interface ReadinessView {
  state: ReadinessState;
  storage: StorageState;
}
