import { useQuery, type Query, type QueryKey } from '@tanstack/react-query';
import { useCallback } from 'react';
import { errorMessage } from './errorMessage';
import { statusOf } from './matterApi';
import type { MatterResource } from './matterResource';
import { useLastFailure } from './useLastFailure';
import { withTimeout } from './withTimeout';

/** A failed live read is tried again this long after its failure: no signal may announce that it can be read again. */
export const LIVE_RETRY_MS = 5_000;
/** Answers that stay the same however often they are asked: a bad request, a refusal, a thing that is not there. */
const FINAL_STATUSES: readonly (number | null)[] = [400, 403, 404];
type PollMs<T> = number | false | ((data: T | undefined) => number | false);

export interface MatterQueryOptions<T> {
  queryKey: QueryKey;
  /**
   * Gets a signal when `timeoutMs` is set: it aborts the request at the timeout. React-query's own signal is not used:
   * reading it makes react-query cancel the read whenever its last component unmounts (also React's StrictMode double
   * mount), which sends the request again.
   */
  queryFn: (signal?: AbortSignal) => Promise<T>;
  /** Permissions known and granted: a request the API would answer with 403 is never sent. */
  enabled: boolean;
  /**
   * A live read: what the sidecar cannot answer now is not shown, so while the read fails the data is dropped, and the
   * read is repeated every LIVE_RETRY_MS (not after a final answer) until it succeeds.
   */
  live?: boolean;
  /** Reads again this often while the browser tab is visible, and once when it is visible again. */
  pollMs?: PollMs<T>;
  /** A request pending after this long counts as failed, so one hung request cannot stop the polling. */
  timeoutMs?: number;
}

const pollOf = <T>(pollMs: PollMs<T> | undefined, data: T | undefined): number | false =>
  (typeof pollMs === 'function' ? pollMs(data) : pollMs) ?? false;

/** The poll interval for the data the hook shows: none for a failed live read, whose cached data is not shown. */
const shownPollOf = <T>(query: Query<T, Error>, live: boolean, pollMs: PollMs<T> | undefined): number | false =>
  pollOf(pollMs, live && query.state.status === 'error' ? undefined : query.state.data);

function intervalOf<T>(query: Query<T, Error>, live: boolean, pollMs: PollMs<T> | undefined): number | false {
  const poll = shownPollOf(query, live, pollMs);
  if (!live || query.state.status !== 'error') return poll;
  return FINAL_STATUSES.includes(statusOf(query.state.error)) ? poll : LIVE_RETRY_MS;
}

/**
 * One REST read of the plugin through the host's shared react-query cache, with its loading and error state, so a
 * failing request blanks nothing but its own section and components showing the same data share one request. Nothing is
 * requested unless `enabled`. The last good data stays while a refetch fails, except for a live read. The retry policy is
 * ours alone (the host's default does not know `MatterApiError`), and polls pause while the browser tab is hidden.
 * Treat the data as immutable: other components read the same object.
 */
export function useMatterQuery<T>({
  queryKey,
  queryFn,
  enabled,
  live = false,
  pollMs,
  timeoutMs,
}: MatterQueryOptions<T>): MatterResource<T> {
  const result = useQuery<T, Error, T>({
    queryKey,
    queryFn: () => (timeoutMs === undefined ? queryFn() : withTimeout(queryFn, timeoutMs)),
    enabled,
    retry: false,
    // A read that cannot reach the API fails (and shows that) instead of pausing until the browser is online again.
    networkMode: 'always',
    // Every mount reads again (components that mount together share that one request), as does a visible tab.
    staleTime: 0,
    refetchInterval: (query) => intervalOf(query, live, pollMs),
    refetchIntervalInBackground: false,
    refetchOnWindowFocus: (query) => shownPollOf(query, live, pollMs) !== false,
    refetchOnReconnect: false,
  });
  const { refetch: refetchQuery } = result;
  const lastFailure = useLastFailure(result.status, result.isFetching, result.error, JSON.stringify(queryKey));
  const failed = lastFailure !== null;
  const failure = lastFailure?.error ?? null;

  const refetch = useCallback(async () => {
    const next = await refetchQuery();
    return next.status === 'success' ? next.data : null;
  }, [refetchQuery]);

  return {
    data: live && failed ? null : (result.data ?? null),
    // Never empty, or a failure would read as success: an error response may carry no message.
    error: failed ? errorMessage(failure) || `HTTP ${statusOf(failure) ?? ''}`.trim() : null,
    failure,
    loading: result.isLoading && !failed,
    updatedAt: result.dataUpdatedAt,
    refetch,
  };
}
