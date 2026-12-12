import {
  estimateLiveBill,
  hasBillableRates,
  hasBillingFactor,
  liveSessionMeters,
  unsplitLivePricing,
  type LiveBillMeter,
} from './live-bill';

const start = '2026-12-12T10:00:00Z';
const estimate = (
  usage: { billingFactor?: number | null; creditsPerUsage?: number; perMinute?: number },
  elapsedMs: number,
  charges: (number | null)[] = [],
) => {
  const full = { startTime: start, sessionDurationCreditsPerMinute: usage.perMinute ?? 0, ...usage };
  return estimateLiveBill({
    usage: full,
    pricing: unsplitLivePricing(full),
    elapsedMs,
    meters: charges.map((chargeCredits) => ({ chargeCredits })),
  });
};

describe('estimateLiveBill', () => {
  it('does not estimate a session whose billing factor the API withheld', () => {
    expect(hasBillingFactor({})).toBe(false);
    expect(estimate({ perMinute: 1 }, 600_000)).toBeNull();
  });

  it('applies the given factor, and 100 for a legacy session without one', () => {
    expect(estimate({ perMinute: 1, billingFactor: 50 }, 600_000)?.amount).toBe(5);
    expect(hasBillingFactor({ billingFactor: null })).toBe(true);
    expect(estimate({ perMinute: 1, billingFactor: null }, 600_000)?.amount).toBe(10);
  });

  it('bills every started minute and adds the fee per use and the meters', () => {
    const elapsed = 20 * 60_000 + 31_000;
    expect(estimate({ creditsPerUsage: 100, perMinute: 25, billingFactor: 100 }, elapsed, [84])).toEqual({
      flatCredits: 100,
      minutes: 21,
      minuteCredits: 525,
      meterCredits: 84,
      discount: 0,
      amount: 709,
    });
  });

  it('rounds the factor like the bill: the discount is the difference to the total', () => {
    const bill = estimate({ creditsPerUsage: 100, perMinute: 25, billingFactor: 50 }, 21 * 60_000);
    expect(bill).toMatchObject({ discount: 313, amount: 312 });
  });

  it('rounds a split session with the parts before it', () => {
    const usage = { startTime: '2026-12-12T10:10:30Z', sessionDurationCreditsPerMinute: 10, billingFactor: 100 };
    const pricing = { flatCredits: 0, priorCredits: 110, roundingStartTime: start };
    // 10.5 min before and 1 min now are 12 started minutes; the parts before already billed 11.
    expect(estimateLiveBill({ usage, pricing, elapsedMs: 60_000, meters: [] })).toMatchObject({
      minutes: 1,
      amount: 10,
    });
  });

  it('gives no estimate for figures that cannot be charged exactly', () => {
    expect(estimate({ perMinute: Number.MAX_SAFE_INTEGER, billingFactor: 100 }, 600_000)).toBeNull();
    expect(estimate({ perMinute: 0.5, billingFactor: 100 }, 600_000)).toBeNull();
  });
});

describe('hasBillableRates', () => {
  it('is true for a fee per use, minutes or a paid meter, frozen or live', () => {
    expect(hasBillableRates({}, [])).toBe(false);
    expect(hasBillableRates({ meterRates: [{ meterId: 1, creditsPerUnit: 0 }] }, [{ creditsPerUnit: 0 }])).toBe(false);
    expect(hasBillableRates({ creditsPerUsage: 1 }, [])).toBe(true);
    expect(hasBillableRates({ sessionDurationCreditsPerMinute: 1 }, [])).toBe(true);
    expect(hasBillableRates({ meterRates: [{ meterId: 1, creditsPerUnit: 1 }] }, [])).toBe(true);
    expect(hasBillableRates({}, [{ creditsPerUnit: 1 }])).toBe(true);
  });
});

describe('liveSessionMeters', () => {
  const usage = { id: 9, meterRates: [{ meterId: 1, creditsPerUnit: 35 }] };
  const session = (usageId: number, chargeCredits: number | null, sessionId: string | null = `m${usageId}`) => ({
    usageId,
    sessionId,
    creditsPerUnit: 35,
    chargeCredits,
  });
  const read = (live: LiveBillMeter[] | undefined, otherRunningIds: number[] = [], parallel = false) =>
    liveSessionMeters({ usage, live, parallel, otherRunningIds });

  it('waits until the readings are loaded and every paid meter has one', () => {
    expect(read(undefined)).toEqual({ meters: [], waiting: true });
    expect(read([]).waiting).toBe(true);
    expect(read([{ id: 1, session: session(9, null) }]).waiting).toBe(true);
    expect(read([{ id: 1, session: session(9, 84) }])).toEqual({
      meters: [{ ...session(9, 84), id: 1 }],
      waiting: false,
    });
  });

  it('waits while a meter still shows the session before', () => {
    expect(read([{ id: 1, session: session(8, 84) }]).waiting).toBe(true);
  });

  it('finds the own share of a shared meter and never takes the one of somebody else', () => {
    const live = [{ id: 1, session: session(8, 500), sessions: [session(8, 500), session(9, 42)] }];
    expect(read(live, [8], true)).toEqual({ meters: [{ ...session(9, 42), id: 1 }], waiting: false });
  });

  it('does not wait for a meter another running session holds', () => {
    expect(read([{ id: 1, session: session(8, 500) }], [8], true)).toEqual({ meters: [], waiting: false });
  });

  it('does not wait for a skipped meter session on a machine with parallel sessions', () => {
    const live = [{ id: 1, session: session(9, null, null) }];
    expect(read(live, [], true).waiting).toBe(false);
    expect(read(live).waiting).toBe(true);
  });
});
