import type { DeviceFacts, DeviceHealthState, IcdFacts, NodeHealth } from '@attraccess/matter-contract';
import { deriveHealth } from './derive';

export type HealthFacts = Pick<
  NodeHealth,
  'connectionState' | 'subscriptionActive' | 'maxIntervalSec' | 'intermittent' | 'icd'
>;
type Reason = NodeHealth['reason'];
export type DeviceFault = NonNullable<NodeHealth['fault']>;

/** The shortest gap between two liveness-only reports of one node. */
export const MIN_ALIVE_REPORT_MS = 30_000;

const sameIcd = (left: IcdFacts | null, right: IcdFacts | null) => JSON.stringify(left) === JSON.stringify(right);

/**
 * The health of one node: its managed subscription and the state derived from it. `update`, `alive`, `mark`, `setFault`
 * and `refresh` return the report to publish, or null when nothing a consumer needs changed. Liveness alone is published
 * at most every half negotiated interval (and never more often than {@link MIN_ALIVE_REPORT_MS}), so a quiet device
 * does not flood the stream; a change of the derived state is always published.
 */
export class NodeHealthTracker {
  #facts: HealthFacts = {
    connectionState: 'disconnected',
    subscriptionActive: false,
    maxIntervalSec: null,
    intermittent: false,
    icd: null,
  };
  /** The last negotiated interval and ICD facts: they still say how long silence is normal after a loss. */
  #interval: number | null = null;
  #icd: IcdFacts | null = null;
  #reason: Reason = 'unknown';
  #changedAt: Date;
  readonly #observedSince: Date;
  #lastReportAt: Date | null = null;
  #lastAliveAt: Date | null = null;
  #maxEventNumber: bigint | null = null;
  #lastPublishedAt = 0;
  #state: DeviceHealthState = 'unknown';
  #stateSince: Date;
  #fault: DeviceFault | null = null;
  /** The state changed since the last published report, possibly through a read. */
  #unpublished = false;

  constructor(
    readonly fabricId: () => string | null,
    readonly nodeId: string,
    private readonly now: () => Date = () => new Date(),
    private readonly device: () => DeviceFacts | undefined = () => undefined,
  ) {
    this.#observedSince = now();
    this.#changedAt = this.#observedSince;
    this.#stateSince = this.#observedSince;
  }

  get facts(): HealthFacts {
    return this.#facts;
  }

  get fault(): DeviceFault | null {
    return this.#fault;
  }

  /** Applies new facts; returns the report when one of them or the derived state changed. */
  update(facts: Partial<HealthFacts>, reason: Reason): NodeHealth | null {
    const next = { ...this.#facts, ...facts };
    const changed =
      next.connectionState !== this.#facts.connectionState ||
      next.subscriptionActive !== this.#facts.subscriptionActive ||
      next.maxIntervalSec !== this.#facts.maxIntervalSec ||
      next.intermittent !== this.#facts.intermittent ||
      !sameIcd(next.icd, this.#facts.icd);
    this.#facts = next;
    this.#interval = next.maxIntervalSec ?? this.#interval;
    this.#icd = next.icd ?? this.#icd;
    if (!changed) return this.refresh();
    this.#reason = reason;
    this.#changedAt = this.now();
    if (next.subscriptionActive) this.#lastAliveAt = this.#changedAt;
    this.#derive();
    return this.#publish();
  }

  /** A data report arrived. Never published by itself: the report is visible on its own. */
  reported(): void {
    const at = this.now();
    this.#lastReportAt = at;
    this.#lastAliveAt = at;
  }

  /** The subscription proved alive (a report, an empty keep-alive or a check-in). */
  alive(reason: Reason = 'subscription_alive'): NodeHealth | null {
    const at = this.now();
    this.#lastAliveAt = at;
    if (reason === 'checked_in') this.#reason = reason;
    this.#derive();
    const changed = this.#unpublished;
    const interval = this.#facts.maxIntervalSec;
    const gap = Math.max(MIN_ALIVE_REPORT_MS, interval === null ? MIN_ALIVE_REPORT_MS : (interval * 1_000) / 2);
    if (!changed && at.getTime() - this.#lastPublishedAt < gap) return null;
    this.#reason = reason;
    return this.#publish();
  }

  /** Records an event number; the highest one seen is part of the report. */
  sawEvent(eventNumber: bigint): void {
    if (this.#maxEventNumber === null || eventNumber > this.#maxEventNumber) this.#maxEventNumber = eventNumber;
  }

  /** Publishes the current health once, for a fact that is not part of the tracked set (a restart, a leave). */
  mark(reason: Reason): NodeHealth | null {
    this.#reason = reason;
    this.#changedAt = this.now();
    this.#derive();
    return this.#publish();
  }

  /** Raises or clears a device fault. */
  setFault(fault: DeviceFault | null): NodeHealth | null {
    if (fault === this.#fault) return null;
    this.#fault = fault;
    this.#changedAt = this.now();
    this.#derive();
    return this.#publish();
  }

  /** Derives the state again: silence alone turns a node stale or unreachable. */
  refresh(): NodeHealth | null {
    this.#derive();
    return this.#unpublished ? this.#publish() : null;
  }

  /** The current health, or null while there is no fabric. */
  current(): NodeHealth | null {
    const fabricId = this.fabricId();
    if (fabricId === null) return null;
    this.#derive();
    const device = this.device();
    return {
      fabricId,
      nodeId: this.nodeId,
      ...this.#facts,
      lastReportAt: this.#lastReportAt?.toISOString() ?? null,
      lastAliveAt: this.#lastAliveAt?.toISOString() ?? null,
      maxEventNumber: this.#maxEventNumber === null ? null : this.#maxEventNumber.toString(),
      reason: this.#reason,
      changedAt: this.#changedAt.toISOString(),
      state: this.#state,
      stateSince: this.#stateSince.toISOString(),
      fault: this.#fault,
      ...(device ? { device } : {}),
    };
  }

  /** Whether the derived state changed. */
  #derive(): boolean {
    const at = this.now();
    const state = deriveHealth(
      {
        connectionState: this.#facts.connectionState,
        maxIntervalSec: this.#interval,
        icd: this.#icd,
        intermittent: this.#facts.intermittent,
        lastAliveAt: this.#lastAliveAt,
        observedSince: this.#observedSince,
        fault: this.#fault,
        reason: this.#reason,
      },
      at.getTime(),
    );
    if (state === this.#state) return false;
    this.#state = state;
    this.#stateSince = at;
    this.#unpublished = true;
    return true;
  }

  #publish(): NodeHealth | null {
    this.#unpublished = false;
    const report = this.current();
    if (report) this.#lastPublishedAt = this.now().getTime();
    return report;
  }
}
