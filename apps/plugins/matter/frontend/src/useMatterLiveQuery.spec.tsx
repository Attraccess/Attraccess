// @vitest-environment jsdom
import { PluginLiveUpdatesProvider } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeLiveClient } from './test-utils/liveClient';
import { LIVE_FALLBACK_POLL_MS } from './useMatterLive';
import { LIVE_REQUEST_TIMEOUT_MS, useMatterLiveQuery } from './useMatterLiveQuery';

let client: QueryClient;
let live: ReturnType<typeof createFakeLiveClient>;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>
    <PluginLiveUpdatesProvider client={live.client}>{children}</PluginLiveUpdatesProvider>
  </QueryClientProvider>
);

const mount = (queryFn: () => Promise<string>) =>
  renderHook(() => useMatterLiveQuery({ queryKey: ['live'], queryFn, enabled: true, topic: 'devices' }), { wrapper });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  client = new QueryClient();
  live = createFakeLiveClient();
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.useRealTimers();
  focusManager.setFocused(undefined);
});

describe('useMatterLiveQuery', () => {
  it('reads again on a signal, once however many components follow the topic', async () => {
    const load = vi.fn(async () => 'data');
    const first = mount(load);
    mount(load);
    mount(load);
    await waitFor(() => expect(first.result.current.data).toBe('data'));
    expect(load).toHaveBeenCalledTimes(1);
    act(() => live.push('devices'));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('polls while the topic is unavailable, pauses while the browser tab is hidden and catches up when visible', async () => {
    const load = vi.fn(async () => 'data');
    const { result } = mount(load);
    await waitFor(() => expect(result.current.data).toBe('data'));

    act(() => live.unavailable('devices'));
    expect(result.current.stale).toBe(true);
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS));
    expect(load).toHaveBeenCalledTimes(2);

    act(() => focusManager.setFocused(false));
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS * 3));
    expect(load).toHaveBeenCalledTimes(2);

    act(() => focusManager.setFocused(true));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS));
    expect(load).toHaveBeenCalledTimes(4);

    // A signal means the topic works again: no more polling.
    act(() => live.push('devices'));
    expect(result.current.stale).toBe(false);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(5));
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS * 2));
    expect(load).toHaveBeenCalledTimes(5);
  });

  it('reads once more after a read that runs when signals arrive, and shows that newer answer', async () => {
    const answers: ((value: string) => void)[] = [];
    const load = vi.fn(() => new Promise<string>((resolve) => answers.push(resolve)));
    const { result } = mount(load);
    mount(load);
    act(() => answers[0]('first'));
    await waitFor(() => expect(result.current.data).toBe('first'));

    await act(async () => live.push('devices'));
    expect(load).toHaveBeenCalledTimes(2);
    // More changes while that read runs (it may have been answered before them): one more read follows it.
    await act(async () => live.push('devices'));
    await act(async () => live.push('devices'));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => answers[1]('before the later changes'));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(3));
    await act(async () => answers[2]('after every change'));
    await waitFor(() => expect(result.current.data).toBe('after every change'));
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('reads again after its first load when a signal arrives during it', async () => {
    const answers: ((value: string) => void)[] = [];
    const load = vi.fn(() => new Promise<string>((resolve) => answers.push(resolve)));
    const { result } = mount(load);
    await act(async () => live.push('devices'));
    expect(load).toHaveBeenCalledTimes(1);
    await act(async () => answers[0]('before the change'));
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await act(async () => answers[1]('after the change'));
    await waitFor(() => expect(result.current.data).toBe('after the change'));
  });

  it('keeps the data current under a steady stream of signals slower to answer than they arrive', async () => {
    const load = vi.fn(
      () => new Promise<number>((resolve) => setTimeout(() => resolve(load.mock.calls.length), 1_500)),
    );
    const { result } = renderHook(
      () => useMatterLiveQuery({ queryKey: ['stream'], queryFn: load, enabled: true, topic: 'devices' }),
      { wrapper },
    );
    for (let second = 0; second < 10; second += 1) {
      await act(async () => live.push('devices'));
      await act(async () => vi.advanceTimersByTimeAsync(1_000));
    }
    await act(async () => vi.advanceTimersByTimeAsync(3_000));
    // About one read per answer time (not one per signal), and the last one started after the last signal.
    expect(load.mock.calls.length).toBeLessThanOrEqual(9);
    expect(result.current.data).toBe(load.mock.calls.length);
  });

  it('reads again after the connection to the topic came back, once with the host refreshing every query', async () => {
    const load = vi.fn(async () => 'data');
    const { result } = mount(load);
    mount(load);
    mount(load);
    await waitFor(() => expect(result.current.data).toBe('data'));
    act(() => live.unavailable('devices'));
    // The host refreshes every query when its live connection is back, then tells the subscribers (in this order).
    act(() => {
      void client.invalidateQueries();
      live.reconnect('devices');
    });
    expect(result.current.stale).toBe(false);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
    await act(async () => vi.advanceTimersByTimeAsync(50));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('keeps polling while the topic is unavailable when a read hangs: it fails after LIVE_REQUEST_TIMEOUT_MS', async () => {
    const load = vi.fn(async () => 'data');
    const { result } = mount(load);
    await waitFor(() => expect(result.current.data).toBe('data'));
    act(() => live.unavailable('devices'));
    load.mockImplementation(() => new Promise<string>(() => undefined));
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS));
    expect(load).toHaveBeenCalledTimes(2);
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_REQUEST_TIMEOUT_MS + 100));
    expect(result.current.error).toBe('The request timed out.');
    expect(result.current.data).toBeNull();
    load.mockResolvedValue('back');
    await act(async () => vi.advanceTimersByTimeAsync(LIVE_FALLBACK_POLL_MS));
    await waitFor(() => expect(result.current.data).toBe('back'));
  });
});
