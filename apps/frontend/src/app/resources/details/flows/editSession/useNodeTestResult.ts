import { useCallback, useContext, useMemo, useSyncExternalStore } from 'react';
import { runDataOf, type NodeRunData } from './nodeRunData';
import { NodeRunDataContext } from './nodeRunDataContext';

const noSubscription = () => () => undefined;

/**
 * How a node did in the newest test of this page (status and time), for its mark on the canvas; undefined without
 * such a result. Selects only these two values, so new log entries re-render a canvas node only when they change.
 */
export function useNodeTestResult(nodeId: string | null | undefined): Pick<NodeRunData, 'status' | 'at'> | undefined {
  const store = useContext(NodeRunDataContext);
  const subscribe = store?.subscribe ?? noSubscription;
  const testEntry = useCallback(() => {
    const entry = store && nodeId ? runDataOf(store.get(), nodeId) : undefined;
    // A recorded run of the saved flow is no test result.
    return entry && entry.source !== 'recorded' ? entry : undefined;
  }, [store, nodeId]);
  const readStatus = useCallback(() => testEntry()?.status, [testEntry]);
  const readAt = useCallback(() => testEntry()?.at, [testEntry]);
  const status = useSyncExternalStore(subscribe, readStatus, readStatus);
  const at = useSyncExternalStore(subscribe, readAt, readAt);
  return useMemo(() => (status ? { status, at } : undefined), [status, at]);
}
