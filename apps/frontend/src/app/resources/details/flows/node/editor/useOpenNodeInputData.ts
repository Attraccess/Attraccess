import { useMemo } from 'react';
import { useNodeRunData } from '../../editSession/useNodeRunData';
import type { NodeInputData } from '../../insertValue/NodeInputDataContext';

/**
 * The input data the insert-value picker of a node's dialog offers. Read only while the dialog is open: every canvas
 * node renders an editor.
 */
export function useOpenNodeInputData(nodeId: string | null, isOpen: boolean): NodeInputData {
  const runData = useNodeRunData(isOpen ? nodeId : null);
  const input = runData?.input;
  const truncated = runData?.inputTruncated;
  return useMemo(() => ({ input, truncated }), [input, truncated]);
}
