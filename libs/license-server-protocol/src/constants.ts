/** Version of the wire protocol. A server may refuse (or adapt to) instances that speak another version. */
export const LICENSE_SERVER_PROTOCOL_VERSION = 1;

/** The URL paths of the license server API, below its origin. */
export const LICENSE_SERVER_PATHS = {
  health: '/health',
  register: '/api/v1/instances/register',
  sync: '/api/v1/instances/sync',
  events: '/api/v1/instances/events',
  telemetry: '/api/v1/instances/telemetry',
} as const;

/** The names of the server-sent events on {@link LICENSE_SERVER_PATHS.events}. */
export const LICENSE_SERVER_EVENTS = {
  /** The key list of the instance changed. Carries no key data: the instance syncs to fetch the list. */
  keysChanged: 'keys-changed',
} as const;

/** Heartbeats are SSE comment lines sent about this often, so proxies do not close an idle stream. */
export const LICENSE_SERVER_HEARTBEAT_INTERVAL_MS = 30_000;

/** A key list holds at most this many keys. */
export const KEY_LIST_MAX_KEYS = 20;

/**
 * Domain separation of key-list signatures. A list is signed over this prefix followed by its canonical JSON. A Licenso
 * token is signed over `<base64url header>.<base64url payload>`, which can never start with this prefix (its colon is
 * no base64url character), so a signature of one kind never verifies as the other.
 */
export const KEY_LIST_SIGNATURE_CONTEXT = 'attraccess-key-list:v1.';

export const KEY_LIST_FORMAT = 'attraccess-key-list';
