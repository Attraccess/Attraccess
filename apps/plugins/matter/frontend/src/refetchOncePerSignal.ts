import { hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query';

/** Per cache, the keys whose refetch for a signal is already started (this delivery) or queued (after a running read). */
const handled = new WeakMap<QueryClient, Set<string>>();

/**
 * Refetches the query of `queryKey` for one live signal. Several components on one topic each get the signal: the
 * first refetches, the others (in the same delivery) do nothing, so one signal sends one request per key. A read that
 * is already running may have been answered before the change the signal announces: it is left to finish and the key
 * is read once more after it, however many signals arrive meanwhile. So a stream of signals never starves the data,
 * and at most one read runs with one more queued.
 */
export function refetchOncePerSignal(queryClient: QueryClient, queryKey: QueryKey): void {
  let keys = handled.get(queryClient);
  if (!keys) {
    keys = new Set();
    handled.set(queryClient, keys);
  }
  const hash = hashKey(queryKey);
  if (keys.has(hash)) return;
  keys.add(hash);
  const refetch = () => queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: false });
  const running = queryClient.getQueryState(queryKey)?.fetchStatus === 'fetching';
  if (!running) {
    queueMicrotask(() => keys.delete(hash));
    void refetch();
    return;
  }
  // Joins the running read; once it settled, the read that follows the signal starts.
  void refetch().finally(() => {
    keys.delete(hash);
    void refetch();
  });
}
