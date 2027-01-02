import type { Logger } from '@nestjs/common';
import { sessionStartOf, type UsageSession } from '@attraccess/application-models';
import type { BillingService } from '../../../../billing/charges/billing.service';
import type { StopResourceUsageSessionPayload } from '../../websocket.types';
import { readerBillingSummary } from './reader-billing-summary';

type SessionEndSummary = Pick<StopResourceUsageSessionPayload, 'durationSeconds' | 'billingSummary'>;

/**
 * What the reader shows about a session that just ended. A session whose project was switched ends with its last
 * part, but the summary is about the whole of it: from the session start, with the charges of all parts.
 */
export async function sessionEndSummary(
  /** Null without billing: the summary then names no amount. */
  billingService: BillingService | null,
  logger: Logger,
  usage: UsageSession | undefined,
  userId: number,
): Promise<SessionEndSummary> {
  const startedAt = usage ? sessionStartOf(usage) : undefined;
  const start = startedAt ? new Date(startedAt).getTime() : NaN;
  const end = usage?.endTime ? new Date(usage.endTime).getTime() : NaN;
  const summary: SessionEndSummary =
    Number.isFinite(start) && Number.isFinite(end)
      ? { durationSeconds: Math.max(0, Math.floor((end - start) / 1000)) }
      : {};
  // Only the card holder's own session tells them what it cost.
  if (!billingService || usage?.userId !== userId) return summary;
  const billingSummary = await readerBillingSummary(billingService, logger, usage, userId);
  return billingSummary ? { ...summary, billingSummary } : summary;
}
