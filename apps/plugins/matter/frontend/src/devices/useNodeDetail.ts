import type { MatterResource } from '../matterResource';
import { queryKeys } from '../queryKeys';
import { useMatterLiveQuery } from '../useMatterLiveQuery';
import { getNode, type NodeDetailView } from './api';

/** One node with its endpoints, kept current by the `devices` live topic. Nothing is kept while it cannot be read. */
export function useNodeDetail(nodeId: string, enabled: boolean): MatterResource<NodeDetailView> & { stale: boolean } {
  return useMatterLiveQuery({
    queryKey: queryKeys.node(nodeId),
    queryFn: () => getNode(nodeId),
    enabled,
    topic: 'devices',
  });
}
