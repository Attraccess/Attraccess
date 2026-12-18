// @vitest-environment jsdom
import { PluginLiveUpdatesProvider } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider, focusManager } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createFakeLiveClient } from './test-utils/liveClient';
import { LIVE_FALLBACK_POLL_MS } from './useMatterLive';
import { useMatterLiveQuery } from './useMatterLiveQuery';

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

  it('reads again after the connection to the topic came back, once', async () => {
    const load = vi.fn(async () => 'data');
    const { result } = mount(load);
    await waitFor(() => expect(result.current.data).toBe('data'));
    act(() => live.unavailable('devices'));
    act(() => live.reconnect('devices'));
    expect(result.current.stale).toBe(false);
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  });
});
