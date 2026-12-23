// The results of a query hook whose request failed and that has no data
// FEATURE: every table says that it could not load, with a retry
import { vi } from 'vitest';

/** For mocked query hooks. `refetch` records the table's Retry. */
export function failedQuery(extra: Record<string, unknown> = {}) {
  return {
    data: undefined,
    error: new Error('Unavailable'),
    isError: true,
    isPending: false,
    isLoading: false,
    isFetching: false,
    refetch: vi.fn(),
    ...extra,
  };
}

/** The same query while a retry or poll fetches again: TanStack Query v5 is back to `pending` without an error. */
export function retryingQuery(extra: Record<string, unknown> = {}) {
  return failedQuery({ error: null, isError: false, isPending: true, isLoading: true, isFetching: true, ...extra });
}
