// @vitest-environment jsdom
import { PluginLiveUpdatesProvider } from '@attraccess/plugins-frontend-sdk';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeLiveClient } from './test-utils/liveClient';
import { useMatterLive } from './useMatterLive';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function setup(keys: readonly (readonly string[])[]) {
  const live = createFakeLiveClient();
  const queryClient = new QueryClient();
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={queryClient}>
      <PluginLiveUpdatesProvider client={live.client}>{children}</PluginLiveUpdatesProvider>
    </QueryClientProvider>
  );
  const view = renderHook(() => useMatterLive({ topic: 'devices', enabled: true, queryKeys: keys }), { wrapper });
  return { live, invalidate, ...view };
}

describe('useMatterLive', () => {
  it('refetches its queries on a signal, replacing a read that runs, and joins a running read on a reconnect', () => {
    const { live, invalidate } = setup([['a'], ['b']]);
    act(() => live.push('devices'));
    expect(invalidate.mock.calls).toEqual([
      [{ queryKey: ['a'], exact: true }, { cancelRefetch: true }],
      [{ queryKey: ['b'], exact: true }, { cancelRefetch: true }],
    ]);
    invalidate.mockClear();
    act(() => live.reconnect('devices'));
    expect(invalidate.mock.calls).toEqual([
      [{ queryKey: ['a'], exact: true }, { cancelRefetch: false }],
      [{ queryKey: ['b'], exact: true }, { cancelRefetch: false }],
    ]);
  });

  it('flags the data as possibly stale while the topic is unavailable, and clears the flag with the next signal', () => {
    const { live, result } = setup([['a']]);
    expect(result.current.stale).toBe(false);
    act(() => live.unavailable('devices'));
    expect(result.current.stale).toBe(true);
    act(() => live.push('devices'));
    expect(result.current.stale).toBe(false);
  });
});
