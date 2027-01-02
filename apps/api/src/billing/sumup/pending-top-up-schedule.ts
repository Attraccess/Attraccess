import { BillingTransactionRecord } from '@attraccess/application-models';

/** Up to this age a top-up is checked on every poll run. */
const FRESH_TOP_UP_MS = 15 * 60_000;
const OLD_TOP_UP_INTERVAL_MS = 60 * 60_000;
/** A lookup can take 8 s and runs do not overlap: without a limit a backlog would hold up fresh payments. */
const OLD_TOP_UPS_PER_RUN = 10;

/**
 * Which pending top-ups a poll run asks SumUp about. The times of the last attempts are kept in memory, so after a
 * restart every old top-up is due again.
 */
export class PendingTopUpSchedule {
  private readonly lastAttempts = new Map<number, number>();

  /** The top-ups due now, fresh ones first. `pending` must be all that may need a lookup: the others are forgotten. */
  due(pending: BillingTransactionRecord[], now = Date.now()): BillingTransactionRecord[] {
    const pendingIds = new Set(pending.map(({ id }) => id));
    for (const id of this.lastAttempts.keys()) {
      if (!pendingIds.has(id)) this.lastAttempts.delete(id);
    }

    const isFresh = ({ createdAt }: BillingTransactionRecord) => now - createdAt.getTime() <= FRESH_TOP_UP_MS;
    // Never attempted counts as waiting longest.
    const lastAttempt = ({ id }: BillingTransactionRecord) => this.lastAttempts.get(id) ?? 0;
    const old = pending
      .filter((topUp) => !isFresh(topUp) && now - lastAttempt(topUp) >= OLD_TOP_UP_INTERVAL_MS)
      .sort((a, b) => lastAttempt(a) - lastAttempt(b) || a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, OLD_TOP_UPS_PER_RUN);

    return [...pending.filter(isFresh), ...old];
  }

  attempted(transactionId: number, now = Date.now()): void {
    this.lastAttempts.set(transactionId, now);
  }
}
