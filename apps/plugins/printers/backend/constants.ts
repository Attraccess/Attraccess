export const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
/** `() => Date`, replaced in tests. */
export const PRINTERS_CLOCK = Symbol('printers.clock');
export type Clock = () => Date;

export const PROVIDER_KEY = 'printers';
/** A start through Attraccess waits this long for the printer to report the job. */
export const PENDING_START_MS = 3 * 60_000;
/** Grace period before "print without a session" acts, and for a session to take over a print. */
export const SESSION_GRACE_MS = 5 * 60_000;
/** How long a printer must be away before it counts as offline for the machine's health. */
export const OFFLINE_HEALTH_DELAY_MS = 60_000;
export const HEALTH_KEY_ERROR = 'printer-error';
export const HEALTH_KEY_OFFLINE = 'printer-offline';
export const DEFAULT_MAX_UPLOAD_MB = 200;
export const DEFAULT_RETENTION_DAYS = 365;
