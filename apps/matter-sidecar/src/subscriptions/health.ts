import type { IcdFacts, NodeHealth } from '@attraccess/matter-contract';

export type HealthFacts = Pick<
  NodeHealth,
  'connectionState' | 'subscriptionActive' | 'maxIntervalSec' | 'intermittent' | 'icd'
>;
type Reason = NodeHealth['reason'];

/** The shortest gap between two liveness-only reports of one node. */
export const MIN_ALIVE_REPORT_MS = 30_000;

const sameIcd = (left: IcdFacts | null, right: IcdFacts | null) => JSON.stringify(left) === JSON.stringify(right);

/**
 * The health of the managed subscription to one node. `update` and `alive` return the report to publish, or null when
 * nothing a consumer needs changed. Liveness alone is published at most every half negotiated interval (and never more
 * often than {@link MIN_ALIVE_REPORT_MS}), so a quiet device keeps its staleness window open without flooding the stream.
 */
export class NodeHealthTracker {
  #facts: HealthFacts = {
    connectionState: 'disconnected',
    subscriptionActive: false,
    maxIntervalSec: null,
    intermittent: false,
    icd: null,
  };
  #reason: Reason = 'unknown';
  #changedAt: Date;
  #lastReportAt: Date | null = null;
  #lastAliveAt: Date | null = null;
  #maxEventNumber: bigint | null = null;
  #lastPublishedAt = 0;

  constructor(
    readonly fabricId: () => string | null,
    readonly nodeId: string,
    private readonly now: () => Date = () => new Date(),
  ) {
    this.#changedAt = now();
  }

  get facts(): HealthFacts {
    return this.#facts;
  }

  /** Applies new facts; returns the report when one of them changed. */
  update(facts: Partial<HealthFacts>, reason: Reason): NodeHealth | null {
    const next = { ...this.#facts, ...facts };
    const changed =
      next.connectionState !== this.#facts.connectionState ||
      next.subscriptionActive !== this.#facts.subscriptionActive ||
      next.maxIntervalSec !== this.#facts.maxIntervalSec ||
      next.intermittent !== this.#facts.intermittent ||
      !sameIcd(next.icd, this.#facts.icd);
    this.#facts = next;
    if (!changed) return null;
    this.#reason = reason;
    this.#changedAt = this.now();
    if (next.subscriptionActive) this.#lastAliveAt = this.#changedAt;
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
    const interval = this.#facts.maxIntervalSec;
    const gap = Math.max(MIN_ALIVE_REPORT_MS, interval === null ? MIN_ALIVE_REPORT_MS : (interval * 1_000) / 2);
    if (at.getTime() - this.#lastPublishedAt < gap) return null;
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
    return this.#publish();
  }

  /** The current health, or null while the sidecar has no fabric. */
  current(): NodeHealth | null {
    const fabricId = this.fabricId();
    if (fabricId === null) return null;
    return {
      fabricId,
      nodeId: this.nodeId,
      ...this.#facts,
      lastReportAt: this.#lastReportAt?.toISOString() ?? null,
      lastAliveAt: this.#lastAliveAt?.toISOString() ?? null,
      maxEventNumber: this.#maxEventNumber === null ? null : this.#maxEventNumber.toString(),
      reason: this.#reason,
      changedAt: this.#changedAt.toISOString(),
    };
  }

  #publish(): NodeHealth | null {
    const report = this.current();
    if (report) this.#lastPublishedAt = this.now().getTime();
    return report;
  }
}
