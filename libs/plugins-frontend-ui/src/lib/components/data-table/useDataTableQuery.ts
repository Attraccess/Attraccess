// Turns a query result into the loading and error props of a table whose rows come from that query
// FEATURE: a failed table says so, with a retry, instead of showing an empty list
import type { DataTableErrorState } from './types';
import { useKeptQueryError } from './useKeptQueryError';

/** The parts of a TanStack Query result the hook reads. */
export interface DataTableQueryResult {
  data?: unknown;
  error?: unknown;
  isError?: boolean;
  isLoading?: boolean;
  isPaused?: boolean;
  refetch?: () => unknown;
}

export interface UseDataTableQueryOptions {
  /** Error title and description. `title` defaults to "Could not load the entries". */
  errorMessage?: Pick<DataTableErrorState, 'title' | 'description'>;
  /**
   * What the query asks for, e.g. its path params. A kept error is dropped when it changes, so the error of one
   * user, resource or form does not stand in for the next one's. Compared as JSON.
   */
  resetKey?: unknown;
}

export interface DataTableQueryState {
  isLoading: boolean;
  error: DataTableErrorState | null;
}

/**
 * `DataTable`'s `isLoading` and `error` for a client table: `<DataTable {...useDataTableQuery(query)} rows={query.data} />`.
 *
 * The error is set while the query has no data of its own, and stays (with `isRetrying`) while a retry or poll fetches
 * again, although TanStack Query v5 then reports the query as pending without an error. With data, `error` is null:
 * show a failed refresh yourself, e.g. with a warning `StatusAlert` for `query.isError && query.data !== undefined`.
 * A server-paged table uses `useServerTableQuery` instead.
 */
export function useDataTableQuery(
  query: DataTableQueryResult,
  { resetKey, errorMessage }: UseDataTableQueryOptions = {},
): DataTableQueryState {
  const hasData = query.data !== undefined;
  const failure = query.error ?? (query.isError ? true : null);
  const keptError = useKeptQueryError(failure, hasData, JSON.stringify(resetKey ?? null));
  const hasError = keptError != null && !hasData;
  // Offline, a first load is paused: neither loading nor failed, but not an empty list either. A failed query without
  // data is loading again during its retry, so `isLoading` covers that too. `fetchStatus` and `isFetching` are not read:
  // once read they stay tracked, and every poll would then render the page and rebuild its rows twice.
  const isWaiting = !!query.isLoading || (!hasData && !!query.isPaused);

  return {
    isLoading: !hasError && isWaiting,
    error: hasError ? { ...errorMessage, onRetry: () => void query.refetch?.(), isRetrying: isWaiting } : null,
  };
}
