// Keeps a list query's error on screen while it fetches again
// FEATURE: a failed server table keeps its error and Retry instead of flipping to a spinner or other rows
import { useState } from 'react';

/**
 * The error of a query that has no data of its own, kept while it fetches again. TanStack Query v5 puts such a query
 * back to `pending` and clears `error` for every retry or poll, and placeholder data may then stand in with the rows of
 * another page, so a table built on `error` alone would flip to a spinner or those rows each time. The kept error is
 * dropped once the query's own data arrives or `key` (the query's params) changes. Used by `useServerTableQuery` and
 * `useDataTableQuery`.
 */
export function useKeptQueryError(error: unknown, hasOwnData: boolean, key: string): unknown {
  const [kept, setKept] = useState<{ key: string; error: unknown }>({ key, error: null });
  const next = error && !hasOwnData ? error : hasOwnData || kept.key !== key ? null : kept.error;
  if (kept.key !== key || kept.error !== next) {
    setKept({ key, error: next });
  }
  return next;
}
