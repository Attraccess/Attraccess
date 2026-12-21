import { act, cleanup, renderHook } from '@testing-library/react';
import type { FlowTestStateDto } from '@attraccess/react-query-client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useIsTestActive } from './useIsTestActive';

const START = new Date('2026-12-20T14:00:00Z').getTime();
const waiting = {
  targetNodeId: 'node',
  claimedAt: null,
  finishedAt: null,
  expiresAt: new Date(START + 5 * 60_000).toISOString(),
} as unknown as FlowTestStateDto;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('re-renders only when the wait of the test runs out, not every second', () => {
  let renders = 0;
  const { result } = renderHook(() => {
    renders += 1;
    return useIsTestActive(waiting);
  });
  expect(result.current).toBe(true);
  const settled = renders;

  act(() => vi.advanceTimersByTime(4 * 60_000));
  expect(result.current).toBe(true);
  expect(renders).toBe(settled);

  act(() => vi.advanceTimersByTime(60_000 + 1));
  expect(result.current).toBe(false);
  expect(renders).toBe(settled + 1);
});

it('is not active without a test or once it finished', () => {
  expect(renderHook(() => useIsTestActive(null)).result.current).toBe(false);
  const finished = { ...waiting, finishedAt: new Date(START).toISOString() } as FlowTestStateDto;
  expect(renderHook(() => useIsTestActive(finished)).result.current).toBe(false);
});
