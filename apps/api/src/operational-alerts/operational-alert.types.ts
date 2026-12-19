/** Who may report: core modules, through the `OPERATIONAL_ALERTS` token. Plugins have no access (ATT-1164 v1). */
export const OPERATIONAL_ALERTS = Symbol.for('attraccess.operational-alerts');

export type OperationalAlertSeverity = 'warning' | 'critical';
export type OperationalAlertScope = 'global' | 'instance';
export type OperationalAlertParams = Record<string, string | number>;

/** A text of an alert: a translation key of `operational-alert.<lang>.json` and its `{placeholders}`. */
export interface OperationalAlertText {
  key: string;
  params?: OperationalAlertParams;
}

export interface OperationalAlertReport {
  /** Stable identity, e.g. `sso.oidc.resync_failed:provider:12`; the part before the first `:` is the type. */
  key: string;
  severity: OperationalAlertSeverity;
  /** Rendered per recipient in their language. `{duration}` is filled with how long the failure has lasted. */
  title: OperationalAlertText;
  body: OperationalAlertText;
  /** The one permission that lets someone fix it. Nobody holds it: administrators get the alert. */
  requiredPermission: string;
  /** Relative frontend path of the page that fixes it, e.g. `/settings/sso`. */
  link?: string;
  /** A short error detail; it is redacted before it is stored. Status and error codes only. */
  detail?: string;
  /** How long after the first report the alert may open. Default 10 minutes. */
  openAfterMs?: number;
  /** How many reports it takes to open. Default 3. */
  minOccurrences?: number;
  /**
   * `instance`: the failure is this API instance's own (e.g. its broker connection). The alert stays open until
   * every live instance that reported it has resolved it. Default `global`.
   */
  scope?: OperationalAlertScope;
  /** Leaves out the email channel, for failures of email itself (SMTP). */
  withoutEmail?: boolean;
  /**
   * When the failure began, for a consumer that waits before it reports (MQTT reports a broker after 5 minutes
   * down). Used as the first-seen time of a new alert, so its texts tell how long it really lasted. Default: now.
   */
  failingSince?: Date;
}

/** An open alert as a user who can fix it sees it. */
export interface OpenOperationalAlert {
  key: string;
  type: string;
  severity: OperationalAlertSeverity;
  title: string;
  body: string;
  link: string | null;
  detail: string | null;
  firstSeenAt: Date;
  lastSeenAt: Date;
  occurrenceCount: number;
  openedAt: Date;
}

/**
 * Reports persistent operational errors and their recovery (ATT-1164). Every method is safe to call from a
 * request path: it never throws, failures are logged.
 */
export interface OperationalAlerts {
  report(input: OperationalAlertReport): Promise<void>;
  /** The failure is over (for `instance` scope: on this instance). No notification is sent. */
  resolve(key: string): Promise<void>;
  /** Closes the alert whatever its scope, because what it is about is gone (a deleted server or provider). */
  resolveEverywhere(key: string): Promise<void>;
  listOpenForUser(userId: number, language: string | null | undefined): Promise<OpenOperationalAlert[]>;
}
