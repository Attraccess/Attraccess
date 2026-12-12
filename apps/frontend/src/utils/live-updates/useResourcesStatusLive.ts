import { useQueryClient } from '@tanstack/react-query';
import { UseGetResourceStatusKeyFn } from '@attraccess/react-query-client';
import { useLiveUpdates } from './index';
import type { LivePayloads } from './types';

/**
 * One list-level subscription to "this resource's status changed" for the whole page, instead of one per row (a
 * connection holds at most 256 subscriptions). Each event refetches that resource's status through the existing
 * endpoint, which applies the redaction. Several users of this hook on one page share the one stream.
 */
export function useResourcesStatusLive(options?: {
  enabled?: boolean;
  onEvent?: (event: LivePayloads['resources-status']) => void;
}) {
  const queryClient = useQueryClient();
  useLiveUpdates({
    topic: 'resources-status',
    enabled: options?.enabled,
    onUpdate: (event) => {
      void queryClient.invalidateQueries({
        queryKey: UseGetResourceStatusKeyFn({ path: { resourceId: event.resourceId } }),
      });
      options?.onEvent?.(event);
    },
  });
}
