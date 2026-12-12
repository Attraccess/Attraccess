import { applyPartBillingFactor, cumulativeStartedMinutes, toExactCredits } from './currency';

/** What the estimate of a running session reads of it. Prices are the ones frozen at its start, in minor units. */
export interface LiveBillUsage {
  id: number;
  startTime: string | Date;
  creditsPerUsage?: number | null;
  sessionDurationCreditsPerMinute?: number | null;
  /** Absent when the viewer may not see it; null on a legacy session, which counts as 100. */
  billingFactor?: number | null;
  /** Set when the running record continues a session after a project switch. */
  projectSwitchCharging?: string | null;
  meterRates?: readonly { meterId?: number; creditsPerUnit?: number | null }[] | null;
}

/** One session's readings of a meter, as the live metering endpoint reports them. */
export interface LiveBillMeterSession {
  sessionId?: string | null;
  usageId: number;
  creditsPerUnit: number;
  chargeCredits?: number | null;
}

export interface LiveBillMeter<TSession extends LiveBillMeterSession = LiveBillMeterSession> {
  id: number;
  /** The earliest running session. */
  session?: TSession | null;
  sessions?: readonly TSession[];
}

/** How a running record will be billed: its fee per use, where its minutes are rounded from, what came before. */
export interface LiveBillPricing {
  flatCredits: number;
  priorCredits: number;
  roundingStartTime: string | Date;
}

interface LiveBillInput {
  usage: Pick<LiveBillUsage, 'startTime' | 'sessionDurationCreditsPerMinute' | 'billingFactor'>;
  pricing: LiveBillPricing;
  elapsedMs: number;
  meters: readonly { chargeCredits?: number | null }[];
}

/** A running estimate with the figures it is made of, all in minor units. */
export interface LiveBillEstimate {
  flatCredits: number;
  minutes: number;
  minuteCredits: number;
  meterCredits: number;
  /** What the billing factor takes off (negative when it adds); the rounding follows the bill's. */
  discount: number;
  amount: number;
}

/**
 * Whether the viewer was given the session's billing factor. The API leaves it out for viewers who may not see it
 * (another user's session, seen without a billing or resource permission); a legacy session has it as null.
 */
export function hasBillingFactor(usage: Pick<LiveBillUsage, 'billingFactor'>): boolean {
  return usage.billingFactor !== undefined;
}

const isPaid = (entry: { creditsPerUnit?: number | null }) => (entry.creditsPerUnit ?? 0) > 0;

/** Whether the estimate has anything to show: a fee per use, minutes, or a paid meter. */
export function hasBillableRates(
  usage: Pick<LiveBillUsage, 'creditsPerUsage' | 'sessionDurationCreditsPerMinute' | 'meterRates'>,
  meters: readonly { creditsPerUnit?: number | null }[],
): boolean {
  return (
    (usage.creditsPerUsage ?? 0) > 0 ||
    (usage.sessionDurationCreditsPerMinute ?? 0) > 0 ||
    (usage.meterRates ?? []).some(isPaid) ||
    meters.some(isPaid)
  );
}

/** The session's own entry of every meter it uses. A machine's sessions can share a meter: it is found by usage. */
function ownMeterSession<T extends LiveBillMeterSession>(meter: LiveBillMeter<T>, usageId: number): T | undefined {
  return (
    meter.sessions?.find((session) => session.usageId === usageId) ??
    (meter.session?.usageId === usageId ? meter.session : undefined)
  );
}

/**
 * The readings that belong to a running session, and whether the estimate has to wait for one. `live` is undefined
 * while the readings are not there yet. `otherRunningIds` are the machine's other running sessions when it allows
 * several at once (`parallel`): a meter session of theirs is expected, not stale data to wait for.
 */
export function liveSessionMeters<T extends LiveBillMeterSession>(input: {
  usage: Pick<LiveBillUsage, 'id' | 'meterRates'>;
  live: readonly LiveBillMeter<T>[] | undefined;
  parallel: boolean;
  otherRunningIds: readonly number[];
}): { meters: (T & { id: number })[]; waiting: boolean } {
  const { usage, live, parallel, otherRunningIds } = input;
  if (!live) return { meters: [], waiting: true };
  const heldElsewhere = (session: { usageId: number } | null | undefined) =>
    parallel && !!session && otherRunningIds.includes(session.usageId);
  const meters = live.flatMap((meter) => {
    const own = ownMeterSession(meter, usage.id);
    return own ? [{ ...own, id: meter.id }] : [];
  });
  const stale = live.some(
    (meter) =>
      !!meter.session &&
      meter.session.usageId !== usage.id &&
      !heldElsewhere(meter.session) &&
      !ownMeterSession(meter, usage.id),
  );
  // Without a meter session of its own (parallel sessions) nothing is metered for this session, so nothing is awaited.
  const awaitsCharge = (meter: T) => meter.chargeCredits == null && !(parallel && meter.sessionId === null);
  const missing = (usage.meterRates ?? [])
    .filter(isPaid)
    .some(
      (rate) =>
        !live.some((meter) => meter.id === rate.meterId && heldElsewhere(meter.session)) &&
        !meters.some((meter) => meter.id === rate.meterId && !awaitsCharge(meter)),
    );
  return { meters, waiting: stale || missing || meters.some((meter) => isPaid(meter) && awaitsCharge(meter)) };
}

/** How a running session is billed that no project switch split; the server knows it for a split one. */
export function unsplitLivePricing(usage: Pick<LiveBillUsage, 'creditsPerUsage' | 'startTime'>): LiveBillPricing {
  return { flatCredits: usage.creditsPerUsage ?? 0, roundingStartTime: usage.startTime, priorCredits: 0 };
}

/**
 * What the running record would be billed if it ended now, rounded like the server does. Null when the figures cannot
 * be charged exactly: a running estimate must not crash the resource page or show an imprecise charge. Also null
 * without the billing factor: a withheld factor is unknown, not the 100 of a legacy session.
 */
export function estimateLiveBill({ usage, pricing, elapsedMs, meters }: LiveBillInput): LiveBillEstimate | null {
  if (!hasBillingFactor(usage)) return null;
  try {
    const roundingStart = new Date(pricing.roundingStartTime).getTime();
    // Minutes the earlier parts of the same rounding already started are theirs.
    const minutes = cumulativeStartedMinutes(new Date(usage.startTime).getTime() - roundingStart, elapsedMs);
    const minuteCredits = toExactCredits(usage.sessionDurationCreditsPerMinute ?? 0) * toExactCredits(minutes);
    const meterCredits = meters.reduce((sum, meter) => sum + toExactCredits(meter.chargeCredits ?? 0), BigInt(0));
    const gross = toExactCredits(pricing.flatCredits) + minuteCredits + meterCredits;
    const { amount, discount } = applyPartBillingFactor(
      toExactCredits(pricing.priorCredits),
      gross,
      usage.billingFactor ?? 100,
    );
    return {
      flatCredits: pricing.flatCredits,
      minutes,
      minuteCredits: Number(minuteCredits),
      meterCredits: Number(meterCredits),
      discount,
      amount,
    };
  } catch {
    return null;
  }
}
