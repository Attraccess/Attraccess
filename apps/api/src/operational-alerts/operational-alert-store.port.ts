import type {
  OperationalAlertParams,
  OperationalAlertScope,
  OperationalAlertSeverity,
} from './operational-alert.types';

export const OPERATIONAL_ALERT_STORE = Symbol.for('attraccess.operational-alerts.store');

export type OperationalAlertStatus = 'pending' | 'open';

export interface OperationalAlertOccurrence {
  key: string;
  type: string;
  severity: OperationalAlertSeverity;
  scope: OperationalAlertScope;
  requiredPermission: string;
  titleKey: string;
  titleParams: OperationalAlertParams;
  bodyKey: string;
  bodyParams: OperationalAlertParams;
  link: string | null;
  detail: string | null;
  minOccurrences: number;
  openAfterMs: number;
  withoutEmail: boolean;
  /** For `instance` scope: the reporting instance. */
  instanceId: string | null;
  /** The first-seen time if this occurrence creates the alert (never later than now). */
  failingSince: Date;
}

export interface OperationalAlertRecord extends Omit<OperationalAlertOccurrence, 'instanceId' | 'failingSince'> {
  status: OperationalAlertStatus;
  firstSeenAt: Date;
  lastSeenAt: Date;
  occurrenceCount: number;
  openedAt: Date | null;
  lastNotifiedAt: Date | null;
  notificationCount: number;
  /** Instance id → last report (ISO), for `instance` scope. */
  failingInstances: Record<string, string>;
}

/**
 * The shared alert state, one row per key. Every transition is decided by one conditional statement, so concurrent
 * callers on any number of instances agree: exactly one of them gets it.
 */
export interface OperationalAlertStore {
  /** Creates the row (pending, first seen now) or counts one more occurrence, and returns the row. */
  recordOccurrence(occurrence: OperationalAlertOccurrence, now: Date): Promise<OperationalAlertRecord>;
  /** Opens a pending alert once it reached its thresholds. The row only to the caller that opened it. */
  openIfDue(key: string, now: Date): Promise<OperationalAlertRecord | null>;
  /**
   * Opens every pending alert that reached its thresholds and was reported failing over at least half its window;
   * returns those this caller opened.
   */
  openDuePending(now: Date): Promise<OperationalAlertRecord[]>;
  /**
   * Claims the notification of an open alert that was never notified or last notified at least `windowMs` ago.
   * The row only to the caller that claimed it.
   */
  claimNotification(key: string, now: Date, windowMs: number): Promise<OperationalAlertRecord | null>;
  /** Deletes the alert whatever its scope (its subject is gone); the deleted row only to the caller that deleted it. */
  remove(key: string): Promise<OperationalAlertRecord | null>;
  /** {@link remove} for every alert of a type, pending or open. */
  removeAllOfType(type: string): Promise<OperationalAlertRecord[]>;
  /**
   * The failure is over: deletes a global alert; for an instance-scoped one drops the instance and deletes the alert
   * when no instance is left. The deleted row only to the caller that deleted it.
   */
  resolve(key: string, instanceId: string): Promise<OperationalAlertRecord | null>;
  /** Drops every instance not in `liveInstanceIds`; returns the alerts it deleted because none was left. */
  pruneInstances(liveInstanceIds: string[]): Promise<OperationalAlertRecord[]>;
  listOpen(): Promise<OperationalAlertRecord[]>;
  /** Deletes pending alerts last seen before `before`: an old failure that never persisted. */
  deletePendingSeenBefore(before: Date): Promise<number>;
  countOpenByType(): Promise<Record<string, number>>;
}
