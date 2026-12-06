import { useCallback } from 'react';
import { useMatterLive } from '../useMatterLive';
import { useMatterResource, type MatterResource } from '../useMatterResource';
import { listNodes, type NodeListView } from './api';

/**
 * The devices in the fabric now, kept current by the `devices` live topic. Only requested with `enabled`
 * (`matter.devices.read`). While the sidecar cannot answer, there is no list: the old one is dropped.
 */
export function useNodes(enabled: boolean): MatterResource<NodeListView> & { stale: boolean } {
  const load = useCallback(() => listNodes(), []);
  const resource = useMatterResource(load, enabled, { live: true });
  const { stale } = useMatterLive({ topic: 'devices', enabled, refetch: resource.refetch });
  return { ...resource, stale };
}
