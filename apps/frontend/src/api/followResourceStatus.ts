import type { QueryClient } from '@tanstack/react-query';
import {
  UseGetResourceStatusKeyFn,
  useFindMaintenancesKey,
  useGetResourceHealthKey,
  useResourceUsageGetActiveSessionKey,
} from '@attraccess/react-query-client';

/** The reads a resource's status is derived from: sessions, maintenance and health. */
const STATUS_SOURCE_KEYS = new Set<unknown>([
  useResourceUsageGetActiveSessionKey,
  useFindMaintenancesKey,
  useGetResourceHealthKey,
]);

function resourceIdOf(queryKey: readonly unknown[]): number | undefined {
  const options = queryKey.find((part) => typeof part === 'object' && part !== null && 'path' in part) as
    { path?: { resourceId?: unknown } } | undefined;
  const resourceId = options?.path?.resourceId;
  return typeof resourceId === 'number' ? resourceId : undefined;
}

/**
 * Keeps the compact status chips fresh: whenever the app invalidates a resource's session, maintenance or health
 * read (after starting or ending a session, changing maintenance, clearing a health entry, …), that resource's
 * status read is invalidated too. One subscription covers every such call site, present and future.
 * Returns the unsubscribe function.
 */
export function followResourceStatus(queryClient: QueryClient): () => void {
  return queryClient.getQueryCache().subscribe((event) => {
    if (event.type !== 'updated' || event.action.type !== 'invalidate') return;
    const { queryKey } = event.query;
    if (!STATUS_SOURCE_KEYS.has(queryKey[0])) return;
    const resourceId = resourceIdOf(queryKey);
    if (resourceId === undefined) return;
    void queryClient.invalidateQueries({ queryKey: UseGetResourceStatusKeyFn({ path: { resourceId } }) });
  });
}
