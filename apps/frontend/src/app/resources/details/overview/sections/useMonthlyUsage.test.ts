import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMonthlyUsage } from './useMonthlyUsage';

const calls = vi.hoisted(() => ({
  history: [] as Array<{ query: { startedAfter: string } }>,
  duration: [] as Array<{ start: Date; end: Date }>,
}));

vi.mock('@attraccess/react-query-client', () => ({
  useResourceUsageGetHistory: (options: { query: { startedAfter: string } }) => {
    calls.history.push(options);
    return { data: { total: 2 }, isError: false };
  },
}));
vi.mock('../../../operatingDuration', () => ({
  useOperatingDuration: (_resourceId: number, _enabled: boolean, range: { start: Date; end: Date }) => {
    calls.duration.push(range);
    return { data: { sessionDurationMs: 1000 } };
  },
}));

beforeEach(() => {
  calls.history = [];
  calls.duration = [];
  vi.useFakeTimers({ toFake: ['Date'] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('counts from the first of the current month also in its last hour', () => {
  vi.setSystemTime(new Date(2026, 0, 31, 23, 30));

  renderHook(() => useMonthlyUsage(5));

  const start = new Date(2026, 0, 1);
  expect(calls.history.at(-1)?.query.startedAfter).toBe(start.toISOString());
  expect(calls.duration.at(-1)).toEqual({ start, end: new Date(2026, 1, 1) });
});
