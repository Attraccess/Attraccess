import type { FlowEdgeRecord, FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { getPluginFlowNode } from '../../../plugin-system/flows/node-registry';
import { isCoreTriggerNodeType } from '../schemas/core-node-schemas';
import type { ArmedFlowTest } from './flow-edit-lease.port';

/** What a test run of an unsaved canvas walks instead of the saved graph of its flow. */
export interface FlowTestRun {
  testRunId: string;
  flowId: number;
  /** The resource of a resource flow's test; null for a global flow. */
  resourceId: number | null;
  nodes: ReadonlyMap<string, FlowNodeRecord>;
  edges: readonly FlowEdgeRecord[];
  /** "Load input data": the run stops before this node and records its input. Null for a whole test. */
  targetNodeId: string | null;
  /** With a target, the nodes on a way to it (the target excluded); other nodes never run. Null for a whole test. */
  onTheWay: ReadonlySet<string> | null;
}

/** The test run that covers this node's flow, if any. */
export function testRunOf(node: FlowNodeRecord, options: { testRun?: FlowTestRun }): FlowTestRun | undefined {
  return options.testRun && options.testRun.flowId === node.flowId ? options.testRun : undefined;
}

/** The test a log entry belongs to: its entries are kept longer and reach the editor on every instance. */
export const testRunIdOf = (options: { testRun?: FlowTestRun }) => options.testRun?.testRunId;

/**
 * The nodes from which the target can be reached, the target itself excluded: the steps "Load input data" runs. A side
 * branch that does not lead to the target is not among them.
 */
export function nodesOnTheWayTo(edges: ArmedFlowTest['draft']['edges'], targetNodeId: string): Set<string> {
  const incoming = new Map<string, string[]>();
  for (const edge of edges) incoming.set(edge.target, [...(incoming.get(edge.target) ?? []), edge.source]);
  const found = new Set<string>();
  const queue = [targetNodeId];
  while (queue.length > 0) {
    const nodeId = queue.pop() as string;
    for (const source of incoming.get(nodeId) ?? []) {
      if (source === targetNodeId || found.has(source)) continue;
      found.add(source);
      queue.push(source);
    }
  }
  return found;
}

/** Whether an event starts runs at a node of this type: a core trigger or a plugin trigger (`isInput`). */
export function startsRunsOnEvents(type: string): boolean {
  return isCoreTriggerNodeType(type) || getPluginFlowNode(type)?.isInput === true;
}

/** The nodes of the tested canvas as the engine reads them, each marked with the test. */
export function draftNodeRecords(armed: ArmedFlowTest): FlowNodeRecord[] {
  const now = new Date(armed.test.startedAt);
  return armed.draft.nodes.map((node) => ({
    id: node.id,
    type: node.type as ResourceFlowNodeType,
    position: node.position,
    data: node.data ?? {},
    createdAt: now,
    updatedAt: now,
    resourceId: armed.resourceId,
    flowId: armed.flowId,
    testRunId: armed.test.id,
  }));
}

/** The nodes a trigger may start in this test: every node, or with a target only those on a way to it. */
export function testTriggerCandidates(armed: ArmedFlowTest): FlowNodeRecord[] {
  const nodes = draftNodeRecords(armed);
  if (!armed.test.targetNodeId) return nodes;
  const onTheWay = nodesOnTheWayTo(armed.draft.edges, armed.test.targetNodeId);
  return nodes.filter((node) => onTheWay.has(node.id));
}

export function toTestRun(armed: ArmedFlowTest): FlowTestRun {
  const now = new Date(armed.test.startedAt);
  const target = armed.test.targetNodeId;
  return {
    testRunId: armed.test.id,
    flowId: armed.flowId,
    resourceId: armed.resourceId,
    nodes: new Map(draftNodeRecords(armed).map((node) => [node.id, node])),
    edges: armed.draft.edges.map((edge) => ({
      ...edge,
      sourceHandle: edge.sourceHandle ?? null,
      targetHandle: edge.targetHandle ?? null,
      createdAt: now,
      updatedAt: now,
      resourceId: armed.resourceId,
      flowId: armed.flowId,
    })),
    targetNodeId: target,
    onTheWay: target ? nodesOnTheWayTo(armed.draft.edges, target) : null,
  };
}
