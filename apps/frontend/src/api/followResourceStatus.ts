import { QueryClient, type InvalidateQueryFilters, type QueryKey } from '@tanstack/react-query';
import {
  UseGetResourceStatusKeyFn,
  useFindMaintenancesKey,
  useGetResourceHealthKey,
  useGetResourceStatusKey,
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
    | { path?: { resourceId?: unknown } }
    | undefined;
  const resourceId = options?.path?.resourceId;
  return typeof resourceId === 'number' ? resourceId : undefined;
}

/**
 * The status reads to refresh after the given source reads were invalidated or reset: that resource's status when
 * the key names one, every status read when it is only a source prefix (`[useFindMaintenancesKey]`), else none.
 */
export function statusKeyFollowing(queryKey: QueryKey | undefined): QueryKey | undefined {
  if (!queryKey || !STATUS_SOURCE_KEYS.has(queryKey[0])) return undefined;
  const resourceId = resourceIdOf(queryKey);
  return resourceId === undefined ? [useGetResourceStatusKey] : UseGetResourceStatusKeyFn({ path: { resourceId } });
}

/**
 * Keeps the compact status chips fresh: whenever the app invalidates or resets a resource's session, maintenance or
 * health read (after starting or ending a session, changing maintenance, clearing a health entry, …), that
 * resource's status read is invalidated too. It follows the call, not the cache, so it also works when the source
 * read is not cached on the current page (ending a session from the /resources banner) or is already invalidated.
 */
export class StatusFollowingQueryClient extends QueryClient {
  override invalidateQueries(...args: Parameters<QueryClient['invalidateQueries']>): Promise<void> {
    return this.#withStatus(super.invalidateQueries(...args), args[0]?.queryKey, args[0]?.refetchType);
  }

  override resetQueries(...args: Parameters<QueryClient['resetQueries']>): Promise<void> {
    return this.#withStatus(super.resetQueries(...args), args[0]?.queryKey);
  }

  #withStatus(
    source: Promise<void>,
    queryKey: QueryKey | undefined,
    refetchType?: InvalidateQueryFilters['refetchType'],
  ): Promise<void> {
    const statusKey = statusKeyFollowing(queryKey);
    if (!statusKey) return source;
    return Promise.all([source, super.invalidateQueries({ queryKey: statusKey, refetchType })]).then(() => undefined);
  }
}
