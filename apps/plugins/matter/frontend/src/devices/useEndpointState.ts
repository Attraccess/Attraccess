import { useCallback, useEffect } from 'react';
import { useDocumentVisible } from '../useDocumentVisible';
import { useMatterLive } from '../useMatterLive';
import { useMatterResource, type MatterResource } from '../useMatterResource';
import { getEndpointState, type EndpointStateView } from './api';

/** The API computes freshness at read time and signals nothing, so current entries are re-read this often. */
export const STATE_FRESHNESS_RECHECK_MS = 60_000;

/**
 * The current state of one endpoint, kept current by the `device-state` topic of that endpoint, and read again while
 * an entry is current so it can turn stale (not while the browser tab is hidden).
 */
export function useEndpointState(
  nodeId: string,
  endpointId: number,
  enabled: boolean,
): MatterResource<EndpointStateView> & { stale: boolean } {
  const load = useCallback(() => getEndpointState(nodeId, endpointId), [nodeId, endpointId]);
  const resource = useMatterResource(load, enabled, { live: true });
  const { stale } = useMatterLive({
    topic: 'device-state',
    identifier: `${nodeId}-${endpointId}`,
    enabled,
    refetch: resource.refetch,
  });
  const { data, refetch } = resource;
  const visible = useDocumentVisible();

  useEffect(() => {
    if (!enabled || !visible || !data?.states.some((entry) => entry.freshness === 'fresh')) return;
    const timer = setTimeout(() => void refetch(), STATE_FRESHNESS_RECHECK_MS);
    return () => clearTimeout(timer);
  }, [enabled, visible, data, refetch]);

  return { ...resource, stale };
}
