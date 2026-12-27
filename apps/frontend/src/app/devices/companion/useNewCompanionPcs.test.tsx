import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { useNewCompanionPcs } from './useNewCompanionPcs';

const list = vi.hoisted(() => vi.fn());
// The real query, so that its options count; only the request is replaced.
vi.mock('@attraccess/react-query-client', () => ({
  useListCompanionDevices: (_options: object, _key: unknown, options: object) =>
    useQuery({ queryKey: ['pcs'], queryFn: list, ...options }),
}));

const pcs = (...ids: number[]) => ids.map((id) => ({ id }));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it('keeps looking for new PCs, and measures them by the server, not by an older list', async () => {
  const client = new QueryClient();
  client.setQueryData(['pcs'], pcs(1));
  list.mockResolvedValueOnce(pcs(1, 2)).mockResolvedValueOnce(pcs(1, 2, 3));
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result, unmount } = renderHook(() => useNewCompanionPcs(), { wrapper });

  await act(() => vi.advanceTimersByTimeAsync(100));
  expect(list).toHaveBeenCalledOnce();
  expect(result.current.pcs).toEqual([]);

  await act(() => vi.advanceTimersByTimeAsync(5_000));
  expect(result.current.pcs).toEqual(pcs(3));

  unmount();
  await vi.advanceTimersByTimeAsync(20_000);
  expect(list).toHaveBeenCalledTimes(2);
});
