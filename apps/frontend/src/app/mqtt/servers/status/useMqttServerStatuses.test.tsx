import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STATUS_POLL_INTERVAL_MS, useMqttServerStatuses } from './useMqttServerStatuses';

const mocks = vi.hoisted(() => ({
  visible: true,
  getStatus: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', () => ({
  useMqttServersGetStatus: (...args: unknown[]) => mocks.getStatus(...args),
}));
vi.mock('../../explorer/usePageVisible', () => ({ usePageVisible: () => mocks.visible }));

describe('useMqttServerStatuses', () => {
  beforeEach(() => {
    mocks.getStatus.mockReset().mockReturnValue({ data: undefined, isLoading: true });
  });

  it('polls every 5 s while the page is shown', () => {
    mocks.visible = true;
    const { result } = renderHook(() => useMqttServerStatuses());
    expect(STATUS_POLL_INTERVAL_MS).toBe(5000);
    expect(mocks.getStatus.mock.calls[0][2]).toEqual({ refetchInterval: 5000 });
    expect(result.current).toEqual({ statuses: {}, isLoading: true });
  });

  it('stops polling while the page is hidden', () => {
    mocks.visible = false;
    renderHook(() => useMqttServerStatuses());
    expect(mocks.getStatus.mock.calls[0][2]).toEqual({ refetchInterval: false });
  });

  it('hands on the statuses by server id once they arrived', () => {
    const statuses = { '3': { state: 'connected', since: null, lastError: null } };
    mocks.getStatus.mockReturnValue({ data: statuses, isLoading: false });
    const { result } = renderHook(() => useMqttServerStatuses());
    expect(result.current).toEqual({ statuses, isLoading: false });
  });
});
