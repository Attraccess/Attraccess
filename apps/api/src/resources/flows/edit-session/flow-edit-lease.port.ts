import type {
  FlowCanvasInput,
  FlowEditLease,
  FlowEditLeaseHolder,
  FlowScope,
  FlowTestState,
} from '@attraccess/application-models';
import type { TransactionContext } from '../../../database/transaction-context';

export const FLOW_EDIT_LEASE_STORE = Symbol.for('attraccess.flows.edit-lease-store');

/** A test that waits for a trigger: the unsaved canvas it runs and where its flow belongs. */
export interface ArmedFlowTest {
  flowId: number;
  scope: FlowScope;
  /** The resource of a resource flow; null for a global flow. */
  resourceId: number | null;
  test: FlowTestState;
  draft: FlowCanvasInput;
}

/**
 * The edit leases of flows, stored with the flow so every API instance sees them and none outlives its time, also across
 * restarts. Every method takes the time it acts at; a lease whose `expiresAt` is not after it does not exist.
 */
export interface FlowEditLeaseStore {
  /** The active lease of the flow, or null; with `context`, read inside that transaction. */
  read(flowId: number, now: Date, context?: TransactionContext): Promise<FlowEditLease | null>;

  /**
   * Takes or extends the lease for `holder` until `until`, unless someone else holds an active one. Returns the lease
   * that holds afterwards: `holder`'s own, or the other one. A holder that extends keeps its start and its test.
   */
  acquire(flowId: number, holder: FlowEditLeaseHolder, now: Date, until: Date): Promise<FlowEditLease | null>;

  /**
   * Extends the active lease of `userId` until `until`; it keeps its start and its test. Null when `userId` holds no
   * active lease. Unlike {@link acquire} it never starts a lease: a renewal that arrives after "Save" or "Stop editing",
   * or after the lease ran out (its `expiresAt` is not after `now`), changes nothing but clearing the lapsed lease with
   * its test, so the flow stays running.
   */
  renew(flowId: number, userId: number, now: Date, until: Date): Promise<FlowEditLease | null>;

  /** Ends the lease of `userId` with its test; a lease of someone else stays. */
  release(flowId: number, userId: number, now: Date): Promise<void>;

  /** Arms (or with null, ends) the test of `userId`'s active lease. False when `userId` holds no active lease. */
  setTest(
    flowId: number,
    userId: number,
    now: Date,
    test: FlowTestState | null,
    draft: FlowCanvasInput | null,
  ): Promise<boolean>;

  /** Marks the armed test as started, once: true for the one caller that may run it. */
  claimTest(flowId: number, testId: string, now: Date): Promise<boolean>;

  /** Records that the test's run ended. */
  finishTest(flowId: number, testId: string, failed: boolean, now: Date): Promise<void>;

  /**
   * The tests that wait for a trigger at `now`. Every trigger lookup asks, so the answer may be up to a second old
   * (changes made through this store show at once); `claimTest` decides on the row itself.
   */
  armedTests(now: Date, context?: TransactionContext): Promise<ArmedFlowTest[]>;
}
