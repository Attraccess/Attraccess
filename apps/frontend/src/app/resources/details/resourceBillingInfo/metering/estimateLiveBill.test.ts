import { describe, expect, it } from 'vitest';
import { estimateLiveBill, hasBillingFactor } from './estimateLiveBill';

const input = (usage: { billingFactor?: number | null }) => ({
  usage: { startTime: '2026-09-28T10:00:00Z', sessionDurationCreditsPerMinute: 1, ...usage },
  pricing: { flatCredits: 0, priorCredits: 0, roundingStartTime: '2026-09-28T10:00:00Z' },
  elapsedMs: 10 * 60_000,
  meters: [],
});

describe('estimateLiveBill', () => {
  it('does not estimate a session whose billing factor the API withheld', () => {
    expect(hasBillingFactor({})).toBe(false);
    expect(estimateLiveBill(input({}))).toBeNull();
  });

  it('applies the given factor, and 100 for a legacy session without one', () => {
    expect(estimateLiveBill(input({ billingFactor: 50 }))).toBe(5);
    expect(hasBillingFactor({ billingFactor: null })).toBe(true);
    expect(estimateLiveBill(input({ billingFactor: null }))).toBe(10);
  });
});
