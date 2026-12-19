// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FABRIC_POLL_MS } from '../fabric/useFabricStatus';
import type { MatterPermissions } from '../permissions';
import { STALE_REQUEST_MS, useFabricReadiness } from './useFabricReadiness';

const readiness = vi.hoisted(() => ({ getCommissioningReadiness: vi.fn() }));
vi.mock('./api', () => readiness);

const commissioner: MatterPermissions = {
  known: true,
  canRead: false,
  canManage: false,
  canCommission: true,
  canCommandDirect: false,
  canReadThread: true,
  canManageThread: false,
};

let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);

describe('useFabricReadiness', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    client = new QueryClient();
  });
  afterEach(() => {
    cleanup();
    client.clear();
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('polls again once a stalled request has run for STALE_REQUEST_MS', async () => {
    readiness.getCommissioningReadiness
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValue({ state: 'ready' });
    const { result } = renderHook(() => useFabricReadiness(commissioner, null), { wrapper });
    expect(result.current.readiness).toBe('unknown');
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(1);

    // Polls while the first request is fresh are skipped.
    await act(async () => vi.advanceTimersByTimeAsync(STALE_REQUEST_MS - 1));
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(1);

    // The stalled request fails, and the next poll asks again.
    await act(async () => vi.advanceTimersByTimeAsync(1 + FABRIC_POLL_MS + 10));
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(2);
    expect(result.current.readiness).toBe('ready');
    expect(result.current.loadFailed).toBe(false);
  });

  it('keeps the last answer when a later request fails', async () => {
    readiness.getCommissioningReadiness
      .mockResolvedValueOnce({ state: 'ready', storage: 'ok' })
      .mockRejectedValue(new Error('offline'));
    const { result } = renderHook(() => useFabricReadiness(commissioner, null), { wrapper });
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(result.current.readiness).toBe('ready');
    await act(async () => vi.advanceTimersByTimeAsync(FABRIC_POLL_MS + 10));
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(2);
    expect(result.current.readiness).toBe('ready');
    expect(result.current.loadFailed).toBe(false);
  });
});
