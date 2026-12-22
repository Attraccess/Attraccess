import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router-dom';
import { type FitViewOptions, type Node, useNodesInitialized, useReactFlow } from '@xyflow/react';
import { markLocated } from './markLocated';
import { useMissingNodeNotice } from './useMissingNodeNotice';

/** The element React Flow draws for a node. */
const elementOf = (nodeId: string): HTMLElement | undefined =>
  [...document.querySelectorAll<HTMLElement>('.react-flow__node')].find((element) => element.dataset.id === nodeId);

/**
 * Query selection only changes view state, never node data or unsaved flow edits: the node is selected, centred and
 * gets a ring for a while, which is an attribute of its element. A node that is not in the flow is told once.
 */
export function FlowNodeQuerySelection({
  nodes,
  setNodes,
  fitViewOptions,
}: {
  nodes: Node[];
  setNodes: (update: (nodes: Node[]) => Node[]) => void;
  fitViewOptions?: FitViewOptions;
}) {
  const [params] = useSearchParams();
  const nodeId = params.get('node');
  const initialized = useNodesInitialized();
  const { fitView } = useReactFlow();
  const tellMissing = useMissingNodeNotice();
  const handled = useRef<string | null>(null);
  const unmark = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!nodeId) {
      handled.current = null;
      return;
    }
    if (!initialized || handled.current === nodeId) return;
    handled.current = nodeId;
    unmark.current?.();
    unmark.current = null;
    if (!nodes.some((node) => node.id === nodeId)) {
      tellMissing(nodeId);
      return;
    }
    setNodes((current) => current.map((node) => ({ ...node, selected: node.id === nodeId })));
    void fitView({ ...fitViewOptions, nodes: [{ id: nodeId }], duration: 300, maxZoom: 1 });
    const element = elementOf(nodeId);
    unmark.current = element ? markLocated(element) : null;
  }, [nodeId, initialized, nodes, setNodes, fitView, fitViewOptions, tellMissing]);
  useEffect(() => () => unmark.current?.(), []);
  return null;
}
