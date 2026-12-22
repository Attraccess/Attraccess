import { useResourceIntroducersGetNames } from '@attraccess/react-query-client';
import { isForbiddenError } from '../api/isForbiddenError';
import { useAuth } from './useAuth';

const REFRESH_INTERVAL_MS = 10000;

/**
 * Who introduces and maintains a resource. The only way to read these names: the server refuses them without
 * `resources.read`, and machines with supervision are open to such users too, so for them nothing is requested.
 */
export function useResourceIntroducerNames(resourceId: number, { refresh = false }: { refresh?: boolean } = {}) {
  const { hasPermission } = useAuth();
  const { data, isLoading, isFetched } = useResourceIntroducersGetNames({ path: { resourceId } }, undefined, {
    enabled: hasPermission('resources.read'),
    // A failed request stays failed for a component that mounts later: asking again from there put the resource
    // page into an endless spinner-and-remount loop (ATT-1440).
    retryOnMount: false,
    // A 403 is a decision, not a passing failure.
    refetchInterval: refresh
      ? (query) => (isForbiddenError(query.state.error) ? false : REFRESH_INTERVAL_MS)
      : undefined,
  });

  // Only the first load counts: a request that failed before reads as loading again while it is repeated.
  return { data, isLoading: isLoading && !isFetched };
}
