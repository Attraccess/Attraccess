import { useCallback, useContext, useSyncExternalStore } from 'react';
import { runDataOf, type NodeRunData } from './nodeRunData';
import { NodeRunDataContext } from './nodeRunDataContext';

export type { NodeRunData } from './nodeRunData';

const noSubscription = () => () => undefined;

/**
 * What a node received and gave in the newest test of this page, or else in an earlier test of it (until the newest
 * one reaches the node), or else in the newest recorded run it took part in since the editor opened. Undefined when
 * there is none, for a null node, and outside a flow editor.
 * Re-renders only when this node's data changes.
 */
export function useNodeRunData(nodeId: string | null | undefined): NodeRunData | undefined {
  const store = useContext(NodeRunDataContext);
  const read = useCallback(() => (store && nodeId ? runDataOf(store.get(), nodeId) : undefined), [store, nodeId]);
  return useSyncExternalStore(store?.subscribe ?? noSubscription, read, read);
}
