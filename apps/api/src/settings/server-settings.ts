import { isValidTrustProxyValue } from '../trust-proxy';

/** The parent of the settings that were environment variables before the main secret (see main-secret/moved-variables). */
export const SERVER_PARENT = 'server';

export const SERVER_KEYS = {
  frontendUrl: 'frontend_url',
  /** JSON array of origins. */
  trustedOrigins: 'trusted_origins',
  trustProxy: 'trust_proxy',
  sessionCookieMaxAgeMs: 'session_cookie_max_age_ms',
  maxFileSizeBytes: 'max_file_size_bytes',
  imageCacheMaxAgeDays: 'image_cache_max_age_days',
  /** JSON array of { client_id, client_name?, redirect_uris }. */
  mcpOauthClients: 'mcp_oauth_clients',
  licenseServerEnabled: 'license_server_enabled',
  telemetryEnabled: 'telemetry_enabled',
} as const;

export interface ServerSettings {
  frontendUrl: string | null;
  trustedOrigins: string[];
  /** Raw value as an administrator writes it (hop count, addresses, presets); empty trusts no proxy. */
  trustProxy: string;
  sessionCookieMaxAgeMs: number;
  maxFileSizeBytes: number;
  imageCacheMaxAgeDays: number;
  mcpOauthClients: string;
  /** Null: nobody has decided yet (a new installation before its setup step). Counts as off. */
  licenseServerEnabled: boolean | null;
  telemetryEnabled: boolean | null;
}

/** Uploads are held in memory while they are processed. */
export const MAX_UPLOAD_LIMIT_BYTES = 100 * 1024 * 1024;

export const SERVER_SETTINGS_DEFAULTS: ServerSettings = Object.freeze({
  frontendUrl: null,
  trustedOrigins: [],
  trustProxy: '',
  sessionCookieMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  maxFileSizeBytes: 10 * 1024 * 1024,
  imageCacheMaxAgeDays: 7,
  mcpOauthClients: '',
  licenseServerEnabled: null,
  telemetryEnabled: null,
});

export type StoredServerSettings = { [K in keyof ServerSettings]: string | null };

const numberOr = (stored: string | null, fallback: number): number => {
  const value = Number(stored ?? Number.NaN);
  return Number.isFinite(value) ? value : fallback;
};

const flag = (stored: string | null): boolean | null => (stored === null ? null : stored === 'true');

function storedOrigins(stored: string | null): string[] {
  try {
    const origins: unknown = JSON.parse(stored ?? '[]');
    return Array.isArray(origins) ? origins.filter((origin): origin is string => typeof origin === 'string') : [];
  } catch {
    return [];
  }
}

/** Reads the stored rows. A value nobody could have saved through the API falls back to the safe default. */
export function parseServerSettings(stored: StoredServerSettings): ServerSettings {
  const defaults = SERVER_SETTINGS_DEFAULTS;
  return {
    frontendUrl: stored.frontendUrl,
    trustedOrigins: storedOrigins(stored.trustedOrigins),
    trustProxy: isValidTrustProxyValue(stored.trustProxy) ? (stored.trustProxy ?? '') : '',
    sessionCookieMaxAgeMs: numberOr(stored.sessionCookieMaxAgeMs, defaults.sessionCookieMaxAgeMs),
    maxFileSizeBytes: numberOr(stored.maxFileSizeBytes, defaults.maxFileSizeBytes),
    imageCacheMaxAgeDays: numberOr(stored.imageCacheMaxAgeDays, defaults.imageCacheMaxAgeDays),
    mcpOauthClients: stored.mcpOauthClients ?? '',
    licenseServerEnabled: flag(stored.licenseServerEnabled),
    telemetryEnabled: flag(stored.telemetryEnabled),
  };
}

/** The stored form of one setting; null removes the row (the default applies again). */
export function storedServerSetting(value: ServerSettings[keyof ServerSettings]): string | null {
  if (value === null || value === '') return null;
  if (Array.isArray(value)) return value.length > 0 ? JSON.stringify(value) : null;
  return String(value);
}

let current: ServerSettings = SERVER_SETTINGS_DEFAULTS;

/**
 * The settings in use on this node. Synchronous, because Express, the WebSocket servers and the upload parsers ask per
 * request; ServerSettingsService loads them before the server listens and keeps them current.
 */
export function serverSettings(): Readonly<ServerSettings> {
  return current;
}

export function useServerSettings(next: ServerSettings): void {
  current = next;
}
