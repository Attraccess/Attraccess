import type { ReleaseDecision, ReleaseDecisionCounterRecord } from '@attraccess/application-models';

export interface ReleaseDecisionStore {
  /** Adds one to the counter of the decision, atomically. False when the resource does not exist (any more). */
  increment(decision: ReleaseDecision): Promise<boolean>;
  /** The counters of the given resources, or of every resource. */
  list(resourceIds?: number[]): Promise<ReleaseDecisionCounterRecord[]>;
  /** Granted and denied attempts over all existing resources. */
  totals(): Promise<{ granted: number; denied: number }>;
  /** Resources are deleted softly, so their counters are removed here rather than by the foreign key. */
  deleteForResource(resourceId: number): Promise<void>;
}

export const RELEASE_DECISION_STORE = Symbol.for('attraccess.release-decisions.store');
