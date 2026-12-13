import { nanoid } from 'nanoid';
import {
  ResourceFlowNodeType,
  type FlowDocumentCanvasDto,
  type FlowRepairProblemDto,
  type ResourceFlowNodeDto,
} from '@attraccess/react-query-client';
import { remapLinkTargets } from './remapLinkTargets';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const withLinkTargets = <TNode extends { type?: unknown; data?: unknown }>(
  node: TNode,
  idMap: Map<string, string>,
  flowId: number,
): TNode =>
  node.type === ResourceFlowNodeType.LINK_OUT && isRecord(node.data)
    ? { ...node, data: remapLinkTargets(node.data, idMap, flowId) }
    : node;

/**
 * The text of a flow file with its "Send to flow" nodes pointing at the flow it is imported into, where the receiver is
 * in the file itself. In the file they name the flow it was exported from. A text that is not a flow stays as it is.
 */
export function pointLinksAtFlow(text: string, flowId: number): string {
  try {
    const flow = JSON.parse(text) as unknown;
    if (!isRecord(flow) || !Array.isArray(flow.nodes)) return text;
    const ids = flow.nodes.filter(isRecord).flatMap(({ id }) => (typeof id === 'string' ? [id] : []));
    const idMap = new Map(ids.map((id) => [id, id]));
    const nodes = flow.nodes.map((node) => (isRecord(node) ? withLinkTargets(node, idMap, flowId) : node));
    return JSON.stringify({ ...flow, nodes });
  } catch {
    return text;
  }
}

/** A flow from a file gets new IDs: the flow it was exported from may still exist. Its problems follow their nodes. */
export function withNewIds(
  { nodes, edges }: FlowDocumentCanvasDto,
  problems: readonly FlowRepairProblemDto[],
  flowId: number,
): { canvas: FlowDocumentCanvasDto; problems: FlowRepairProblemDto[] } {
  const idMap = new Map(nodes.map(({ id }) => [id, nanoid()]));
  const newId = (id: string) => idMap.get(id) ?? id;
  return {
    canvas: {
      nodes: nodes.map((node): ResourceFlowNodeDto => ({
        ...withLinkTargets(node, idMap, flowId),
        id: newId(node.id),
      })),
      edges: edges.map((edge) => ({
        ...edge,
        id: nanoid(),
        source: newId(edge.source),
        target: newId(edge.target),
      })),
    },
    problems: problems.map((problem) => ({
      ...problem,
      nodeId: problem.nodeId === null ? null : newId(problem.nodeId),
    })),
  };
}
