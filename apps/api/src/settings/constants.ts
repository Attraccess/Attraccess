export const APP_PARENT = 'app';
export const SMTP_PARENT = 'smtp';

/** What the installation records about itself. */
export const INSTALLATION_PARENT = 'installation';

export const INSTALLATION_KEYS = {
  /** Present once an account had a confirmed email address. The application never removes it. */
  setupCompleted: 'setup_completed',
} as const;

/** Emitted after the stored license keys were saved (added, replaced or removed). The plugin system re-evaluates its license gates. */
export const LICENSE_KEY_CHANGED_EVENT = 'settings.license-key-changed';

/** Emitted after settings of the audit log were saved on this API node. */
export const AUDIT_SETTINGS_CHANGED_EVENT = 'settings.audit-changed';

/**
 * The argument of {@link LICENSE_KEY_CHANGED_EVENT}: `stored` (the default, also when no argument is given) for keys
 * stored on this API node, which tells the other nodes too; `expired` for a key that expired, which every node notices
 * on its own; `remote` for keys another node stored, never passed on again.
 */
export type LicenseKeyChangeOrigin = 'stored' | 'expired' | 'remote';

/** Emitted after the application URL setting changed; the Licenso device id of every key follows it. */
export const APP_URL_CHANGED_EVENT = 'settings.app-url-changed';

export const APP_KEYS = {
  url: 'backend_url',
  publicInternetUrl: 'public_internet_url',
  /** The single key of earlier versions; only read, and removed once the list is written. */
  licenseKey: 'license_key',
  /** JSON array of the license keys (encrypted). */
  licenseKeys: 'license_keys',
  defaultLanguage: 'default_language',
  /** JSON array of the licensed modules an administrator switched off (plain). */
  disabledLicenseModules: 'disabled_license_modules',
  /**
   * JSON array of TEST license keys (plain, not encrypted: they are worthless), written only by `pnpm serve --license`
   * (scripts/dev/dev-license.mts) and read only by development builds (src/license/test-licenses.gate.ts).
   */
  developmentLicenseKeys: 'development_license_keys',
  /** JSON `{ instanceId, version, keys: [{ lid, key }] }` (encrypted): the keys the license server manages. */
  managedLicenseKeys: 'managed_license_keys',
  /** The id the license server gave this instance when it registered (encrypted, like the secret). */
  licenseServerInstanceId: 'license_server_instance_id',
  /** The secret the license server gave this instance (encrypted). */
  licenseServerInstanceSecret: 'license_server_instance_secret',
  /** JSON of the connection state shown in Settings; shared by all API nodes. */
  licenseServerState: 'license_server_state',
} as const;

export const METRICS_PARENT = 'metrics';

export const METRICS_KEYS = {
  apiKey: 'api_key',
  slowQueryThresholdSeconds: 'slow_query_threshold_seconds',
} as const;

export const METRICS_SLOW_QUERY_THRESHOLD_DEFAULT_SECONDS = 0.5;

export const METRICS_TOGGLE_KEYS = {
  http: 'metrics_http_enabled',
  ws: 'metrics_ws_enabled',
  cron: 'metrics_cron_enabled',
  db: 'metrics_db_enabled',
  external: 'metrics_external_enabled',
  sse: 'metrics_sse_enabled',
  flow: 'metrics_flow_enabled',
} as const;

export type MetricsSubsystem = keyof typeof METRICS_TOGGLE_KEYS;

export const METRICS_TOGGLE_DEFAULTS: Record<MetricsSubsystem, boolean> = {
  http: true,
  ws: true,
  cron: true,
  db: false,
  external: true,
  sse: true,
  flow: true,
};

export const SMTP_KEYS = {
  service: 'service',
  host: 'host',
  port: 'port',
  secure: 'secure',
  user: 'user',
  pass: 'pass',
  from: 'from',
} as const;

/** Cache TTL for settings reads. Writes update cache immediately; this only affects reads when DB is changed outside this process. */
export const SETTINGS_CACHE_TTL_MS = 60 * 1000; // 1 minute

export const AUTH_PARENT = 'auth';

export const AUTH_KEYS = {
  rateLimitMaxAttempts: 'rate_limit_max_attempts',
  rateLimitWindowSeconds: 'rate_limit_window_seconds',
  rateLimitLockoutDurationSeconds: 'rate_limit_lockout_duration_seconds',
  rateLimitExponentialBackoff: 'rate_limit_exponential_backoff',
  rateLimitBackoffMultiplier: 'rate_limit_backoff_multiplier',
} as const;

export interface RateLimitPolicy {
  maxAttempts: number;
  windowSeconds: number;
  lockoutDurationSeconds: number;
  exponentialBackoff: boolean;
  backoffMultiplier: number;
}

export const RATE_LIMIT_DEFAULTS: RateLimitPolicy = {
  maxAttempts: 5,
  windowSeconds: 900,
  lockoutDurationSeconds: 900,
  exponentialBackoff: false,
  backoffMultiplier: 2,
};

export const PUSH_PARENT = 'push';

export const PUSH_KEYS = {
  vapidPublicKey: 'vapid_public_key',
  vapidPrivateKey: 'vapid_private_key',
} as const;

export const MESSAGING_PARENT = 'messaging';

export const MESSAGING_KEYS = {
  sendRateLimitMax: 'send_rate_limit_max',
  sendRateLimitWindowSeconds: 'send_rate_limit_window_seconds',
  contactRateLimitMax: 'contact_rate_limit_max',
  contactRateLimitWindowSeconds: 'contact_rate_limit_window_seconds',
} as const;

export interface MessagingRateLimitPolicy {
  /** Max messages a user may send per window. */
  sendMaxPerWindow: number;
  /** Length of the send window in seconds. */
  sendWindowSeconds: number;
  /** Max conversations a user may open per window. */
  contactMaxPerWindow: number;
  /** Length of the contact window in seconds. */
  contactWindowSeconds: number;
}

/** Defaults tuned to be invisible during normal interactive usage while blocking automated abuse. */
export const MESSAGING_RATE_LIMIT_DEFAULTS: MessagingRateLimitPolicy = {
  sendMaxPerWindow: 30,
  sendWindowSeconds: 60,
  contactMaxPerWindow: 10,
  contactWindowSeconds: 60,
};

export const RESOURCES_PARENT = 'resources';

export const RESOURCES_KEYS = {
  activityVisibility: 'activity_visibility',
  listVisibility: 'list_visibility',
} as const;

export const RESOURCE_ACTIVITY_VISIBILITY_VALUES = ['all', 'introduced'] as const;

export type ResourceActivityVisibility = (typeof RESOURCE_ACTIVITY_VISIBILITY_VALUES)[number];

/** A missing stored value means "all", so upgraded instances keep today's behaviour without a migration. */
export const RESOURCE_ACTIVITY_VISIBILITY_DEFAULT: ResourceActivityVisibility = 'all';

/**
 * Who may see the machine list (ATT-843). "authenticated": every signed-in account with resources.read sees all
 * machines. "permitted-only": only machines the account is introduced to, runs, introduces or maintains.
 * There is deliberately no signed-out mode: every route needs a sign-in.
 */
export const RESOURCE_LIST_VISIBILITY_VALUES = ['authenticated', 'permitted-only'] as const;

export type ResourceListVisibility = (typeof RESOURCE_LIST_VISIBILITY_VALUES)[number];

/**
 * A missing or unknown stored value means the restrictive mode: a fresh install has no stored value, and an upgraded
 * instance gets "authenticated" stored by migration 1796300000000.
 */
export const RESOURCE_LIST_VISIBILITY_DEFAULT: ResourceListVisibility = 'permitted-only';

export const ATTRACTAP_PARENT = 'attractap';

export const ATTRACTAP_KEYS = {
  /** "all" (default when unset) or "selected": which readers may enroll and reset cards. */
  cardWriterMode: 'card_writer_mode',
  /** JSON array of reader ids allowed to enroll and reset cards when the mode is "selected". */
  cardWriterReaders: 'card_writer_readers',
  /** "true" lets cards that only offer a UID (no AES) be enrolled and used. Off when unset. Insecure: such cards can be copied. */
  allowUidOnlyCards: 'allow_uid_only_cards',
} as const;
