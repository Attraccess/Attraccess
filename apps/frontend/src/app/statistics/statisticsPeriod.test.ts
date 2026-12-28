import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readPeriod, StatisticsPeriod, writePeriod } from './statisticsPeriod';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 28, 12));
});
afterEach(() => vi.useRealTimers());

const read = (search: string) => {
  const { period, range } = readPeriod(new URLSearchParams(search));
  return [period, range.start.toString(), range.end.toString()];
};

it.each<[StatisticsPeriod, string, string]>([
  ['last30d', '2026-11-29', '2026-12-28'],
  ['lastMonth', '2026-11-01', '2026-11-30'],
  ['last12m', '2025-12-29', '2026-12-28'],
  ['thisYear', '2026-01-01', '2026-12-28'],
  ['lastYear', '2025-01-01', '2025-12-31'],
])('computes %s', (period, start, end) => {
  expect(read(`period=${period}`)).toEqual([period, start, end]);
});

it('reads a custom range and falls back to the last 12 months', () => {
  expect(read('period=custom&start=2026-02-01&end=2026-02-10')).toEqual(['custom', '2026-02-01', '2026-02-10']);
  for (const search of ['', 'period=x', 'period=custom', 'period=custom&start=2026-02-10&end=2026-02-01']) {
    expect(read(search)[0]).toBe('last12m');
  }
});

it('starts a custom range with the shown one and keeps other params', () => {
  const { range } = readPeriod(new URLSearchParams('period=lastMonth'));
  const custom = writePeriod(new URLSearchParams('group=3'), 'custom', range);
  expect(custom.toString()).toBe('group=3&period=custom&start=2026-11-01&end=2026-11-30');
  expect(writePeriod(custom, 'lastYear', range).toString()).toBe('group=3&period=lastYear');
});
