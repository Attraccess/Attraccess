import { act, cleanup, renderHook } from '@testing-library/react';
import { onlineManager, QueryClientProvider, useMutation } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { queryClient } from '../../../api/queryClient';
import { useAutoLogoff } from './useAutoLogoff';

const endSession = vi.hoisted(() => vi.fn());

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useEndSession: (_key: unknown, options: object) => useMutation({ mutationFn: endSession, ...options }),
}));

const reload = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  endSession.mockReset().mockResolvedValue(undefined);
  reload.mockReset();
  vi.spyOn(window.location, 'reload').mockImplementation(reload);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  onlineManager.setOnline(true);
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const start = () =>
  renderHook(() => useAutoLogoff(5), {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  });

it('ends the session and reloads when nobody touched the screen', async () => {
  start();
  await act(() => vi.advanceTimersByTimeAsync(5_100));

  expect(endSession).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});

it('waits for the connection instead of reloading into a session that is still open', async () => {
  onlineManager.setOnline(false);
  start();
  await act(() => vi.advanceTimersByTimeAsync(5_100));
  expect(reload).not.toHaveBeenCalled();

  await act(async () => {
    onlineManager.setOnline(true);
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(endSession).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});
