// Loads every page of an export's infinite query before the download, and stops when a page fails
// FEATURE: CSV export — shared by the resource usage, resource hours and billing transaction exports
import { useCallback, useEffect, useRef, useState } from 'react';

/** The parts of an infinite query result (TanStack Query v5) the fetch-all needs. */
export interface FetchAllPagesQuery {
  status: 'pending' | 'error' | 'success';
  error: unknown;
  errorUpdateCount: number;
  isFetching: boolean;
  hasNextPage: boolean;
  isFetchingNextPage: boolean;
  isFetchNextPageError: boolean;
  fetchNextPage: () => Promise<unknown>;
  refetch: () => Promise<unknown>;
}

/**
 * "Download CSV" asks for every remaining page. A failed page ends that: TanStack Query keeps `hasNextPage` true after
 * the failure, so asking again on every render would request the failed page forever. `error` stays set until the
 * user retries; `retry` asks for the failed page again (or reloads, when the failure was not a later page).
 */
export function useFetchAllPages(query: FetchAllPagesQuery) {
  const {
    status,
    errorUpdateCount,
    isFetching,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    fetchNextPage,
    refetch,
  } = query;
  const [fetchAll, setFetchAll] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const seenErrors = useRef(errorUpdateCount);

  // A new failure while loading every page stops the loading and is shown with a retry.
  useEffect(() => {
    if (errorUpdateCount === seenErrors.current) return;
    seenErrors.current = errorUpdateCount;
    if (!fetchAll) return;
    setFetchAll(false);
    setError(query.error ?? new Error('Loading all rows failed'));
  }, [errorUpdateCount, fetchAll, query.error]);

  useEffect(() => {
    if (fetchAll && hasNextPage && !isFetchingNextPage && !isFetchNextPageError && status !== 'error') {
      void fetchNextPage();
    }
  }, [fetchAll, hasNextPage, isFetchingNextPage, isFetchNextPageError, status, fetchNextPage]);

  // Every page is there: this fetch-all is done. Another range on the same page (browser back/forward) loads only its
  // first page until the next download, and its failures are not shown as a failed fetch-all.
  useEffect(() => {
    if (fetchAll && status === 'success' && !hasNextPage && !isFetching) setFetchAll(false);
  }, [fetchAll, status, hasNextPage, isFetching]);

  const retry = useCallback(() => {
    setError(null);
    setFetchAll(true);
    // A failed later page is asked for again on its own; refetching would reload every page before it.
    void (isFetchNextPageError ? fetchNextPage() : refetch());
  }, [isFetchNextPageError, fetchNextPage, refetch]);

  const fetchAllPages = useCallback(() => {
    if (error) retry();
    else setFetchAll(true);
  }, [error, retry]);

  return {
    fetchAllPages,
    isFetchingAllPages: fetchAll && (hasNextPage || isFetchingNextPage),
    error,
    retry,
    isRetrying: fetchAll && status === 'error' && isFetching,
  };
}
