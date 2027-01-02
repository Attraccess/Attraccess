import type { DataTableQueryResult } from '@attraccess/plugins-frontend-ui';

/**
 * Several queries that one view needs, as one for `useDataTableQuery`. Only those without data count, so a failed
 * refresh does not replace what is shown, and the retry repeats only what failed.
 */
export function combinedQuery(queries: readonly DataTableQueryResult[]): DataTableQueryResult {
  const missing = queries.filter((query) => query.data === undefined);
  return {
    data: missing.length ? undefined : true,
    error: missing.find((query) => query.error)?.error,
    isError: missing.some((query) => query.isError),
    isLoading: missing.some((query) => query.isLoading),
    isPaused: missing.some((query) => query.isPaused),
    refetch: () => missing.filter((query) => query.isError).forEach((query) => void query.refetch?.()),
  };
}
