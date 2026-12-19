import type { MatterResource } from '../matterResource';
import { queryKeys } from '../queryKeys';
import { useMatterLiveQuery } from '../useMatterLiveQuery';
import { listNodes, type NodeListView } from './api';

/**
 * The devices in the fabric now, kept current by the `devices` live topic. Only requested with `enabled`
 * (`matter.devices.read`). While the sidecar cannot answer, there is no list: the old one is dropped.
 */
export function useNodes(enabled: boolean): MatterResource<NodeListView> & { stale: boolean } {
  return useMatterLiveQuery({ queryKey: queryKeys.nodes(), queryFn: () => listNodes(), enabled, topic: 'devices' });
}
