import type { FlowRepairProblem } from '@attraccess/application-models';
import { DEFAULT_OUTPUT_HANDLE } from '../flow-trigger-store.port';
import type { FlowDocumentCanvas, FlowDocumentNode } from './flow-document';

type Edge = FlowDocumentCanvas['edges'][number];

/** The inputs and outputs of a node; null for a type nobody knows, which is a problem of its own. */
export type PortsOf = (type: string) => { inputs: readonly string[]; outputs: readonly string[] } | null;

/** A handle that is left out means the only one there is, or the default output, as in a run. */
function withDefault(handle: string | null, handles: readonly string[] = []): string | null {
  if (handle !== null) return handle;
  if (handles.length === 1) return handles[0];
  return handles.includes(DEFAULT_OUTPUT_HANDLE) ? DEFAULT_OUTPUT_HANDLE : null;
}

/** The canvas with every left out input and output named, as far as it is clear. */
export function withNamedHandles(canvas: FlowDocumentCanvas, portsOf: PortsOf): FlowDocumentCanvas {
  const types = new Map(canvas.nodes.map((node) => [node.id, node.type]));
  const ports = (nodeId: string) => portsOf(types.get(nodeId) ?? '');
  return {
    ...canvas,
    edges: canvas.edges.map((edge) => ({
      ...edge,
      sourceHandle: withDefault(edge.sourceHandle, ports(edge.source)?.outputs),
      targetHandle: withDefault(edge.targetHandle, ports(edge.target)?.inputs),
    })),
  };
}

/** Connections that start or end at no node, or at an input or output the node does not have. */
export function brokenConnections(
  { nodes, edges }: FlowDocumentCanvas,
  portsOf: PortsOf,
  nameOf: (node: FlowDocumentNode) => string | null,
): FlowRepairProblem[] {
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const fits = (nodeId: string, handle: string | null, side: 'inputs' | 'outputs') => {
    const node = byId.get(nodeId);
    if (!node) return false;
    const ports = portsOf(node.type);
    return !ports || (handle !== null && ports[side].includes(handle));
  };
  const isBroken = (edge: Edge) =>
    !fits(edge.source, edge.sourceHandle, 'outputs') || !fits(edge.target, edge.targetHandle, 'inputs');
  return edges.filter(isBroken).map(({ id, source, sourceHandle, target, targetHandle }) => {
    const node = byId.get(source) ?? byId.get(target);
    return {
      nodeId: node?.id ?? null,
      nodeName: node ? nameOf(node) : null,
      nodeType: node?.type ?? null,
      field: null,
      expression: null,
      code: 'broken_connection',
      details: { edgeId: id, source, sourceHandle, target, targetHandle },
    };
  });
}
