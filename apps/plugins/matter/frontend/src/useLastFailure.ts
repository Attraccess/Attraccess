import { useRef } from 'react';

/**
 * What the last failed load of a query threw, kept while the next load runs: react-query clears the error of a query
 * without data when it refetches (its status goes back to `pending`). Null after a success, or for another key. The
 * ref is written during render on purpose: the value depends only on the arguments, so a discarded render writes the
 * same value again.
 */
export function useLastFailure(
  status: string,
  fetching: boolean,
  error: unknown,
  key: string,
): { error: unknown } | null {
  const last = useRef<{ key: string; error: unknown } | null>(null);
  if (status === 'error') last.current = { key, error };
  else if (status === 'success' || !fetching || last.current?.key !== key) last.current = null;
  return last.current;
}
