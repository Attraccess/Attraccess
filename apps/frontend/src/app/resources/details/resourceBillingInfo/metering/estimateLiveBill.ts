import { applyPartBillingFactor, cumulativeStartedMinutes, toExactCredits } from '@attraccess/shared';
import type { ResourceUsage, RunningPartBilling } from '@attraccess/react-query-client';

interface LiveBillInput {
  usage: Pick<ResourceUsage, 'startTime' | 'sessionDurationCreditsPerMinute' | 'billingFactor'>;
  pricing: Pick<RunningPartBilling, 'flatCredits' | 'priorCredits'> & { roundingStartTime: string | Date };
  elapsedMs: number;
  meters: { chargeCredits?: number | null }[];
}

/**
 * Whether the viewer was given the session's billing factor. The API leaves it out for viewers who may not see it
 * (another user's session, seen without a billing or resource permission); a legacy session has it as null.
 */
export function hasBillingFactor(usage: Pick<ResourceUsage, 'billingFactor'>): boolean {
  return usage.billingFactor !== undefined;
}

/** Whether anything in the running session costs credits: a fee per use, minutes, or a paid meter. */
export function hasBillableRates(
  usage: Pick<ResourceUsage, 'creditsPerUsage' | 'sessionDurationCreditsPerMinute'>,
  paidRates: readonly unknown[],
  meters: readonly { creditsPerUnit?: number | null }[],
): boolean {
  return (
    (usage.creditsPerUsage ?? 0) > 0 ||
    (usage.sessionDurationCreditsPerMinute ?? 0) > 0 ||
    paidRates.length > 0 ||
    meters.some((meter) => (meter.creditsPerUnit ?? 0) > 0)
  );
}

/**
 * What the running record would be billed if it ended now, rounded like the server does. Null when the figures cannot
 * be charged exactly: a running estimate must not crash the resource page or show an imprecise charge. Also null
 * without the billing factor: a withheld factor is unknown, not the 100 of a legacy session.
 */
export function estimateLiveBill({ usage, pricing, elapsedMs, meters }: LiveBillInput): number | null {
  if (!hasBillingFactor(usage)) return null;
  try {
    const roundingStart = new Date(pricing.roundingStartTime).getTime();
    // Minutes the earlier parts of the same rounding already started are theirs.
    const minutes = cumulativeStartedMinutes(new Date(usage.startTime).getTime() - roundingStart, elapsedMs);
    const gross =
      toExactCredits(pricing.flatCredits) +
      toExactCredits(usage.sessionDurationCreditsPerMinute ?? 0) * toExactCredits(minutes) +
      meters.reduce((sum, meter) => sum + toExactCredits(meter.chargeCredits ?? 0), BigInt(0));
    return applyPartBillingFactor(toExactCredits(pricing.priorCredits), gross, usage.billingFactor ?? 100).amount;
  } catch {
    return null;
  }
}
