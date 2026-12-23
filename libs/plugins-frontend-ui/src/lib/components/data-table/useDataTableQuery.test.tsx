// @vitest-environment happy-dom
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useDataTableQuery } from './useDataTableQuery';

afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
});

/** A real query per user, so the tests see TanStack Query's own reset of a failed query that fetches again. */
function renderQuery(request: (userId: number) => Promise<string[]>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return renderHook(
    ({ userId }: { userId: number }) => {
      const query = useQuery({ queryKey: ['items', userId], queryFn: () => request(userId) });
      return {
        query,
        table: useDataTableQuery(query, {
          resetKey: userId,
          errorMessage: { title: 'No items', description: 'Later' },
        }),
      };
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
    await waitFor(() =>
      expect(result.current.table.error).toMatchObject({ title: 'No items', description: 'Later', isRetrying: false }),
    );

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

  it('shows a first load without a network as loading, not as an empty list', () => {
    onlineManager.setOnline(false);
    const { result } = renderQuery(() => Promise.resolve([]));
    expect(result.current.query).toMatchObject({ isPending: true, isLoading: false });
    expect(result.current.table).toEqual({ isLoading: true, error: null });
  });

  it('shows a retry without a network as pending', async () => {
    const { result } = renderQuery(() => Promise.reject(new Error('offline')));
    await waitFor(() => expect(result.current.table.error).not.toBeNull());

    onlineManager.setOnline(false);
    act(() => result.current.table.error?.onRetry?.());
    await waitFor(() => expect(result.current.table.error?.isRetrying).toBe(true));
  });

  it('does not render again for a poll that brings the same data, also after a failed first load', async () => {
    const request = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue(['a']);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    let renders = 0;
    const { result } = renderHook(
      () => {
        renders += 1;
        const query = useQuery({ queryKey: ['items'], queryFn: request });
        return { rows: query.data, table: useDataTableQuery(query) };
      },
      {
        wrapper: ({ children }: { children: ReactNode }) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      },
    );
    await waitFor(() => expect(result.current.table.error).not.toBeNull());
    act(() => result.current.table.error?.onRetry?.());
    await waitFor(() => expect(result.current.rows).toEqual(['a']));

    const rendersBefore = renders;
    await act(async () => {
      await client.refetchQueries({ queryKey: ['items'] });
      // TanStack Query tells the components on a timer, after the request settled.
      await new Promise((resolve) => setTimeout(resolve, 20));
    });
    expect(request).toHaveBeenCalledTimes(3);
    expect(renders).toBe(rendersBefore);
  });
});
