import type { TransactionScope } from '../../../database/unit-of-work';

export const SESSION_END_FAILURE_STORE = Symbol.for('attraccess.usage.session-end-failure-store');

/**
 * How many tries to end a running session failed because a device did not do its part. The count belongs to the
 * session: whoever tries, on every channel, across restarts, extensions and project switches.
 */
export interface SessionEndFailureStore {
  countFailedEnds(usageId: number, context?: TransactionScope): Promise<number>;

  /** Adds one failed try; nothing happens when the session has ended meanwhile. */
  recordFailedEnd(usageId: number, context?: TransactionScope): Promise<void>;
}
