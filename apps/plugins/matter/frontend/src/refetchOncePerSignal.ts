import { hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query';

/** The keys refetched by the signal being delivered now, per cache. The host delivers a signal to all subscribers at once. */
const refetching = new WeakMap<QueryClient, Set<string>>();

/**
 * Refetches the query of `queryKey` for one live signal. Several components on one topic each get the signal: the
 * first refetches, the others (in the same delivery) do nothing, so one signal sends one request per key. A read that
 * is already running is replaced, not joined: it may have been answered before the change the signal announces.
 */
export function refetchOncePerSignal(queryClient: QueryClient, queryKey: QueryKey): void {
  let keys = refetching.get(queryClient);
  if (!keys) {
    keys = new Set();
    refetching.set(queryClient, keys);
  }
  const hash = hashKey(queryKey);
  if (keys.has(hash)) return;
  keys.add(hash);
  queueMicrotask(() => keys.delete(hash));
  void queryClient.invalidateQueries({ queryKey, exact: true }, { cancelRefetch: true });
}
