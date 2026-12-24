/**
 * What a machine does with a session whose second try to end failed too, because its device did not do its part
 * (ATT-1760). Without the maintenance license module every machine behaves like `KEEP_RUNNING`.
 */
export enum FailedSessionEndAction {
  /** End the session and start a maintenance. */
  START_MAINTENANCE = 'start-maintenance',
  /** End the session and file a maintenance request. */
  REQUEST_MAINTENANCE = 'request-maintenance',
  /** Keep the session running; people may try again as often as they like. */
  KEEP_RUNNING = 'keep-running',
}

/** What became of a session that ended although its device did not do its part. The machine may still be on. */
export enum EndedDespiteDevice {
  /** Somebody who manages the machine forced the end. */
  FORCED = 'forced',
  MAINTENANCE_STARTED = 'maintenance-started',
  /** A maintenance was already active, so no second one was started. */
  MAINTENANCE_ACTIVE = 'maintenance-active',
  MAINTENANCE_REQUESTED = 'maintenance-requested',
  /** The session ended, but the maintenance request could not be filed. */
  MAINTENANCE_REQUEST_FAILED = 'maintenance-request-failed',
}
