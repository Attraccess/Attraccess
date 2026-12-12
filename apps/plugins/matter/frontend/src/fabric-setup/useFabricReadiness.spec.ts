import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
  canReadResourceDevices: false,
};

describe('useFabricReadiness', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.resetAllMocks();
  });

  it('polls again once a stalled request has run for STALE_REQUEST_MS', async () => {
    readiness.getCommissioningReadiness
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValue({ state: 'ready' });
    const { result } = renderHook(() => useFabricReadiness(commissioner, null));
    expect(result.current.readiness).toBe('unknown');
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(1);

    // Polls while the first request is fresh are skipped.
    await act(async () => vi.advanceTimersByTimeAsync(STALE_REQUEST_MS - 1));
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(1);

    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(readiness.getCommissioningReadiness).toHaveBeenCalledTimes(2);
    expect(result.current.readiness).toBe('ready');
  });
});
