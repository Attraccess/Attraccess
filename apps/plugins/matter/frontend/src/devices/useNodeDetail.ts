import { useCallback } from 'react';
import { useMatterLive } from '../useMatterLive';
import { useMatterResource, type MatterResource } from '../useMatterResource';
import { getNode, type NodeDetailView } from './api';

/** One node with its endpoints, kept current by the `devices` live topic. Nothing is kept while it cannot be read. */
export function useNodeDetail(nodeId: string, enabled: boolean): MatterResource<NodeDetailView> & { stale: boolean } {
  const load = useCallback(() => getNode(nodeId), [nodeId]);
  const resource = useMatterResource(load, enabled, { live: true });
  const { stale } = useMatterLive({ topic: 'devices', enabled, refetch: resource.refetch });
  return { ...resource, stale };
}
