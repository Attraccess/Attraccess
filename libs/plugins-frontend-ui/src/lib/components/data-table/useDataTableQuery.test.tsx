// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDataTableQuery } from './useDataTableQuery';

afterEach(cleanup);

/** A real query per user, so the tests see TanStack Query's own reset of a failed query that fetches again. */
function renderQuery(request: (userId: number) => Promise<string[]>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    ({ userId }: { userId: number }) => {
      const query = useQuery({ queryKey: ['items', userId], queryFn: () => request(userId) });
      return { query, table: useDataTableQuery(query, { resetKey: userId, title: 'No items' }) };
    },
    {
      initialProps: { userId: 1 },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
}

/** A request the test settles by hand. */
function pending() {
  let resolve!: (rows: string[]) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<string[]>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe('useDataTableQuery', () => {
  it('keeps the error while the failed query fetches again and drops it once data arrives', async () => {
    const retry = pending();
    const request = vi.fn().mockRejectedValueOnce(new Error('offline')).mockReturnValue(retry.promise);
    const { result } = renderQuery(request);

    expect(result.current.table).toEqual({ isLoading: true, error: null });
    await waitFor(() => expect(result.current.table.error).toMatchObject({ title: 'No items', isRetrying: false }));

    act(() => result.current.table.error?.onRetry?.());
    await waitFor(() => expect(result.current.table.error?.isRetrying).toBe(true));
    // TanStack Query itself is back to pending without an error.
    expect(result.current.query).toMatchObject({ isPending: true, error: null });
    expect(result.current.table.isLoading).toBe(false);

    await act(async () => retry.resolve(['a']));
    await waitFor(() => expect(result.current.table).toEqual({ isLoading: false, error: null }));
  });

  it('drops the error when the query asks for something else', async () => {
    const next = pending();
    const { result, rerender } = renderQuery((userId) =>
      userId === 1 ? Promise.reject(new Error('offline')) : next.promise,
    );
    await waitFor(() => expect(result.current.table.error).not.toBeNull());

    rerender({ userId: 2 });
    expect(result.current.table).toEqual({ isLoading: true, error: null });
  });

  it('reports no error for a failed refresh while there is data', async () => {
    const request = vi.fn().mockResolvedValueOnce([]).mockRejectedValue(new Error('offline'));
    const { result } = renderQuery(request);
    await waitFor(() => expect(result.current.query.data).toEqual([]));

    await act(() => result.current.query.refetch());
    await waitFor(() => expect(result.current.query.isError).toBe(true));
    expect(result.current.table).toEqual({ isLoading: false, error: null });
  });

  it('copes with a result that has only data and isLoading', () => {
    const { result } = renderHook(() => useDataTableQuery({ data: undefined, isLoading: true }));
    expect(result.current).toEqual({ isLoading: true, error: null });
  });

  it('shows a paused first load as loading, not as an empty list', () => {
    const { result } = renderHook(() => useDataTableQuery({ data: undefined, fetchStatus: 'paused' }));
    expect(result.current.isLoading).toBe(true);
  });
});
