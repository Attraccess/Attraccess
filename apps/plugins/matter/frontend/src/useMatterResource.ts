import { useCallback, useEffect, useRef, useState } from 'react';
import { errorMessage } from './errorMessage';
import { statusOf } from './matterApi';

export interface MatterResource<T> {
  data: T | null;
  /** The message of the last failed load; cleared by the next success. */
  error: string | null;
  /** What the last failed load threw (to translate its code); cleared by the next success. */
  failure: unknown;
  /** True until the first load finished. A refetch does not set it again. */
  loading: boolean;
  /** Loads again. Resolves with the data (or null on failure). Only the newest request may update the state. */
  refetch: () => Promise<T | null>;
}

/**
 * One REST read with its own loading and error state, so a failing request blanks nothing but its own section. It
 * loads when `enabled` (permissions known and granted: a request the API would answer with 403 is never sent) and
 * whenever `load` changes; wrap `load` in `useCallback`. The last good data stays while a refetch fails, except for a
 * live read (`live`): what the sidecar cannot answer now is not shown, so a failed refetch drops the data.
 */
export function useMatterResource<T>(
  load: () => Promise<T>,
  enabled = true,
  { live = false }: { live?: boolean } = {},
): MatterResource<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [loading, setLoading] = useState(enabled);
  const sequence = useRef(0);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const refetch = useCallback(async () => {
    const mine = ++sequence.current;
    try {
      const next = await load();
      if (!mounted.current || mine !== sequence.current) return next;
      setData(next);
      setError(null);
      setFailure(null);
      return next;
    } catch (thrown) {
      if (mounted.current && mine === sequence.current) {
        // Never empty, or a failure would read as success: an error response may carry no message.
        setError(errorMessage(thrown) || `HTTP ${statusOf(thrown) ?? ''}`.trim());
        setFailure(thrown);
        if (live) setData(null);
      }
      return null;
    } finally {
      if (mounted.current && mine === sequence.current) setLoading(false);
    }
  }, [load, live]);

  useEffect(() => {
    if (!enabled) {
      sequence.current += 1;
      setLoading(false);
      return;
    }
    setLoading(true);
    void refetch();
  }, [enabled, refetch]);

  return { data, error, failure, loading, refetch };
}
