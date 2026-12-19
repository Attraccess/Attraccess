// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MatterApiError } from '../../matterApi';
import { TestQueryProvider, createTestQueryClient } from '../../test-utils/queryClient';
import { useBleReaders } from './useBleReaders';

const api = vi.hoisted(() => ({ listBleReaders: vi.fn() }));
vi.mock('./bluetoothApi', () => api);

const reader = { readerId: 1, name: 'Reader 1', available: true };

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

function mount(enabled = true) {
  const client = createTestQueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => (
    <TestQueryProvider client={client}>{children}</TestQueryProvider>
  );
  return { client, ...renderHook(() => useBleReaders(enabled), { wrapper }) };
}

describe('useBleReaders', () => {
  it('offers the readers the host lists', async () => {
    api.listBleReaders.mockResolvedValue({ available: true, readers: [reader] });
    const { result } = mount();
    await waitFor(() => expect(result.current.available).toBe(true));
    expect(result.current.readers).toEqual([reader]);
    expect(api.listBleReaders).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['refused', new MatterApiError('Forbidden', 403, null)],
    ['failed', new Error('Network down')],
  ])('counts a %s request as "no Bluetooth"', async (_, failure) => {
    api.listBleReaders.mockRejectedValue(failure);
    const { result } = mount();
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current).toMatchObject({ available: false, readers: [], readersError: null });
  });

  it('counts a failed read as "no Bluetooth" even when an earlier answer is still cached', async () => {
    api.listBleReaders.mockResolvedValue({ available: true, readers: [reader] });
    const { result, client } = mount();
    await waitFor(() => expect(result.current.available).toBe(true));
    api.listBleReaders.mockRejectedValue(new Error('Network down'));
    await act(async () => client.refetchQueries());
    await waitFor(() => expect(result.current.available).toBe(false));
    expect(result.current.readers).toEqual([]);
  });

  it('asks nothing while disabled', async () => {
    mount(false);
    await act(async () => undefined);
    expect(api.listBleReaders).not.toHaveBeenCalled();
  });
});
