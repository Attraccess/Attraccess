import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useMaintenanceNow } from './useMaintenanceNow';

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-09-01T12:00:00Z'));
});
afterEach(() => vi.useRealTimers());

it('moves only when the next upcoming maintenance starts', () => {
  const maintenances = [
    { startTime: '2026-09-01T11:00:00Z' },
    { startTime: '2026-09-01T12:00:30Z' },
    { startTime: '2026-09-01T12:00:10Z', completedAt: '2026-09-01T11:00:00Z' },
  ];
  const { result } = renderHook(() => useMaintenanceNow(maintenances));
  const first = result.current;

  act(() => vi.advanceTimersByTime(29_999));
  expect(result.current).toBe(first);

  act(() => vi.advanceTimersByTime(1));
  expect(result.current.toISOString()).toBe('2026-09-01T12:00:30.000Z');

  // Nothing upcoming any more: no timer keeps ticking.
  expect(vi.getTimerCount()).toBe(0);
});

it('runs no timer when nothing is upcoming', () => {
  renderHook(() => useMaintenanceNow([{ startTime: '2026-09-01T11:00:00Z' }]));
  expect(vi.getTimerCount()).toBe(0);
});

it('catches up at once when new data holds a start that already passed', () => {
  const { result, rerender } = renderHook(({ list }) => useMaintenanceNow(list), {
    initialProps: { list: [] as { startTime: string }[] },
  });
  act(() => vi.setSystemTime(new Date('2026-09-01T13:00:00Z')));
  rerender({ list: [{ startTime: '2026-09-01T12:30:00Z' }] });
  act(() => vi.advanceTimersByTime(0));
  expect(result.current.toISOString()).toBe('2026-09-01T13:00:00.000Z');
});
