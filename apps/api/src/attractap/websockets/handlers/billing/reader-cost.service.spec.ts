import type { UsageSession } from '@attraccess/application-models';
import { ReaderCostService } from './reader-cost.service';

const EUR = { currency: 'EUR', minorUnit: 2 };
const START = new Date('2026-12-12T09:00:00.000Z');
/** 20 minutes and 31 seconds in: 21 started minutes. */
const NOW = new Date('2026-12-12T09:20:31.000Z');

const session = (overrides: Record<string, unknown> = {}) =>
  ({
    id: 99,
    resourceId: 10,
    userId: 1,
    startTime: START,
    creditsPerUsage: 100,
    sessionDurationCreditsPerMinute: 25,
    operatingDurationCreditsPerMinute: 0,
    billingFactor: 100,
    projectSwitchCharging: null,
    meterRates: [],
    resource: { type: 'machine', maxParallelSessions: 1 },
    ...overrides,
  }) as unknown as UsageSession;

const meter = (overrides: Record<string, unknown> = {}) => {
  const entry = {
    sessionId: 's',
    usageId: 99,
    meterName: 'Strom',
    creditsPerUnit: 35,
    latestValue: '2.4',
    chargeCredits: 84,
    ...overrides,
  };
  return { id: 1, session: entry, sessions: [entry] };
};

describe('ReaderCostService', () => {
  const billing = { getRunningPartBilling: jest.fn() };
  const usages = { getActiveSessionsForResource: jest.fn() };
  const prices = { additionalItems: jest.fn() };
  const service = new ReaderCostService(billing as never, usages as never, prices as never);
  const costOf = (usage: UsageSession, live: unknown[] = []) => service.costOf(usage, live as never, EUR, NOW);

  beforeEach(() => {
    jest.resetAllMocks();
    usages.getActiveSessionsForResource.mockResolvedValue([{ id: 99 }]);
    prices.additionalItems.mockResolvedValue(new Map([[10, []]]));
  });

  it('lists the fee, the started minutes and the meters, and their total', async () => {
    await expect(costOf(session({ meterRates: [{ meterId: 1, creditsPerUnit: 35 }] }), [meter()])).resolves.toEqual({
      state: 'amount',
      total: '7,09 EUR',
      rows: [
        { kind: 'use', amount: '1,00 EUR' },
        { kind: 'minutes', minutes: 21, rate: '0,25 EUR', amount: '5,25 EUR' },
        { kind: 'meter', name: 'Strom', quantity: '2,4', rate: '0,35 EUR', amount: '0,84 EUR' },
      ],
    });
  });

  it('applies the factor stored at the start, rounded like the bill', async () => {
    const cost = await costOf(session({ billingFactor: 50 }));

    expect(cost).toMatchObject({ state: 'amount', total: '3,12 EUR' });
    expect(cost?.rows?.at(-1)).toEqual({ kind: 'factor', factor: 50, amount: '-3,13 EUR' });
  });

  it('names the parts that are only known at the end', async () => {
    prices.additionalItems.mockResolvedValue(new Map([[10, [{ name: 'Absaugung', credits: 50 }]]]));

    await expect(costOf(session({ operatingDurationCreditsPerMinute: 10 }))).resolves.toMatchObject({
      state: 'amount',
      total: '6,25 EUR',
      missing: { operating: true, items: ['Absaugung'] },
    });
  });

  it('gives no amount while a priced meter has no reading', async () => {
    const waiting = meter({ latestValue: null, chargeCredits: null });
    const cost = await costOf(session({ meterRates: [{ meterId: 1, creditsPerUnit: 35 }] }), [waiting]);

    expect(cost).toEqual({ state: 'waiting' });
  });

  it('says so when only the end of the session tells the price', async () => {
    const cost = await costOf(
      session({ creditsPerUsage: 0, sessionDurationCreditsPerMinute: 0, operatingDurationCreditsPerMinute: 10 }),
    );

    expect(cost).toEqual({ state: 'afterUse', missing: { operating: true } });
  });

  it('has nothing to say about a free session', async () => {
    await expect(costOf(session({ creditsPerUsage: 0, sessionDurationCreditsPerMinute: 0 }))).resolves.toBeUndefined();
  });

  it('shows only the own share of a shared meter, and that it is provisional', async () => {
    usages.getActiveSessionsForResource.mockResolvedValue([{ id: 98 }, { id: 99 }]);
    const other = { ...meter().session, usageId: 98, latestValue: '9', chargeCredits: 999 };
    const own = { ...meter().session, latestValue: '1.2', chargeCredits: 42, shared: true, provisional: true };
    const cost = await costOf(
      session({
        creditsPerUsage: 0,
        meterRates: [{ meterId: 1, creditsPerUnit: 35 }],
        resource: { type: 'machine', maxParallelSessions: 2 },
      }),
      [{ id: 1, session: other, sessions: [other, own] }],
    );

    expect(cost).toMatchObject({ total: '5,67 EUR', provisional: true, provisionalMeter: 'Strom' });
    expect(cost?.rows?.at(-1)).toMatchObject({ quantity: '1,2', amount: '0,42 EUR', shared: true });
  });

  it('estimates only the part since a project split', async () => {
    billing.getRunningPartBilling.mockResolvedValue({ flatCredits: 0, priorCredits: 0, roundingStartTime: START });
    const cost = await costOf(session({ projectSwitchCharging: 'continue' }));

    expect(billing.getRunningPartBilling).toHaveBeenCalledWith(99);
    expect(cost).toMatchObject({ state: 'amount', total: '5,25 EUR', split: true });
  });

  it('answers unavailable instead of an old amount when something fails', async () => {
    usages.getActiveSessionsForResource.mockRejectedValue(new Error('database gone'));

    await expect(costOf(session())).resolves.toEqual({ state: 'unavailable' });
  });

  it('cuts long meter lists but keeps their amounts in the total', async () => {
    const live = Array.from({ length: 12 }, (_, index) => ({ ...meter({ chargeCredits: 100 }), id: index + 1 }));
    const cost = await costOf(session({ creditsPerUsage: 0, sessionDurationCreditsPerMinute: 0 }), live);

    expect(cost).toMatchObject({ total: '12,00 EUR', omitted: 2 });
    expect(cost?.rows).toHaveLength(10);
  });

  it('keeps the largest cost well below the 4096 byte buffer of the reader', async () => {
    const largest = { latestValue: '999999999.123456789', creditsPerUnit: 999_999_999, chargeCredits: 999_999_999 };
    const live = Array.from({ length: 30 }, (_, index) => ({
      ...meter({ ...largest, meterName: `Zähler ${index} ${'ä'.repeat(80)}`, shared: true, provisional: true }),
      id: index + 1,
    }));
    const items = Array.from({ length: 30 }, (_, index) => ({ name: `Posten ${index} ${'ü'.repeat(80)}`, credits: 1 }));
    prices.additionalItems.mockResolvedValue(new Map([[10, items]]));
    const cost = await costOf(
      session({ creditsPerUsage: 999_999_999, operatingDurationCreditsPerMinute: 1, billingFactor: 33 }),
      live,
    );

    expect(cost).toMatchObject({ state: 'amount', omitted: 20, missing: { moreItems: 25 } });
    expect(Buffer.byteLength(JSON.stringify(cost))).toBeLessThan(2500);
  });
});
