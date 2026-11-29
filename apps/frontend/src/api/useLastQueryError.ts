import { useState } from 'react';

/**
 * The error of a query that has no data, kept while it fetches again. TanStack Query v5 puts such a
 * query back to `pending` and clears `error` for every retry or poll, so an error page built on
 * `error` alone would flip to a spinner each time (ATT-1333). The kept error is dropped once data
 * arrives or `key` (the query's identity, such as the record id) changes.
 */
export function useLastQueryError(error: unknown, hasData: boolean, key: unknown): unknown {
  // With data, TanStack Query keeps `error` itself and callers show the data, so nothing is kept.
  const [kept, setKept] = useState<{ key: unknown; error: unknown }>({ key, error: null });
  const next = error && !hasData ? error : hasData || kept.key !== key ? null : kept.error;
  if (kept.key !== key || kept.error !== next) {
    setKept({ key, error: next });
  }
  return next;
}
