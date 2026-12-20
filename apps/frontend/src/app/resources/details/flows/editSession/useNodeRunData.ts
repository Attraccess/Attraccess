import { useContext } from 'react';
import type { NodeRunData } from './nodeRunData';
import { NodeRunDataContext } from './nodeRunDataContext';

export type { NodeRunData } from './nodeRunData';

/**
 * What a node received and gave in the newest test of this page, or else in the newest recorded run it took part
 * in since the editor opened. Undefined when there is neither, and outside a flow editor.
 */
export function useNodeRunData(nodeId: string | null | undefined): NodeRunData | undefined {
  const byNode = useContext(NodeRunDataContext);
  if (!byNode || !nodeId) return undefined;
  return byNode.test.get(nodeId) ?? byNode.recorded.get(nodeId);
}
