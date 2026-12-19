import type { MatterResource } from '../matterResource';
import { queryKeys } from '../queryKeys';
import { useMatterLiveQuery } from '../useMatterLiveQuery';
import { getEndpointState, type EndpointStateView } from './api';

/** The API computes freshness at read time and signals nothing, so current entries are re-read this often. */
export const STATE_FRESHNESS_RECHECK_MS = 60_000;

const recheckOf = (data: EndpointStateView | undefined) =>
  data?.states.some((entry) => entry.freshness === 'fresh') ? STATE_FRESHNESS_RECHECK_MS : false;

/**
 * The current state of one endpoint, kept current by the `device-state` topic of that endpoint, and read again while
 * an entry is current so it can turn stale (not while the browser tab is hidden).
 */
export function useEndpointState(
  nodeId: string,
  endpointId: number,
  enabled: boolean,
): MatterResource<EndpointStateView> & { stale: boolean } {
  return useMatterLiveQuery({
    queryKey: queryKeys.endpointState(nodeId, endpointId),
    queryFn: () => getEndpointState(nodeId, endpointId),
    enabled,
    topic: 'device-state',
    identifier: `${nodeId}-${endpointId}`,
    recheck: recheckOf,
  });
}
