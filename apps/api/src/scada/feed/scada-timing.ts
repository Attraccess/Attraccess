export interface ScadaTiming {
  /** Settings, license and full state are re-read this often: it repairs lost messages and time-based changes. */
  reconcileMs: number;
  /** How often an instance without the lead tries to take it. */
  lockRetryMs: number;
  /** Changes within this window go out in one message per device. */
  coalesceMs: number;
  /** The publishing instance writes the feed status at least this often. */
  statusHeartbeatMs: number;
  reconnectMinMs: number;
  reconnectMaxMs: number;
  /** On a new connection, the values after births wait this long after the births (see `EdgeNodeSessionOptions`). */
  birthValuesDelayMs: number;
}

export const SCADA_TIMING_DEFAULTS: ScadaTiming = {
  reconcileMs: 60_000,
  lockRetryMs: 5_000,
  coalesceMs: 200,
  statusHeartbeatMs: 10_000,
  reconnectMinMs: 1_000,
  reconnectMaxMs: 30_000,
  birthValuesDelayMs: 10_000,
};

/** A status older than this has no publishing instance behind it any more. */
export const SCADA_STATUS_STALE_MS = 3 * SCADA_TIMING_DEFAULTS.statusHeartbeatMs;

/** Overrides for tests. */
export const SCADA_TIMING = Symbol.for('attraccess.scada.timing');
