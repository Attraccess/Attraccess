import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import type { FlowEdgeRecord, FlowNodeRecord } from '@attraccess/application-models';
import { DEFAULT_OUTPUT_HANDLE, type FlowTriggerStore, type LinkReceiver } from '../../flow-trigger-store.port';

/** A node as the specs build it: the enabled flag of its flow rides along as `flow`. */
export type FakeFlowNode = FlowNodeRecord & { flow?: { enabled: boolean; name?: string; paused?: boolean } | null };

/** An edge of the specs; owner fields are optional and only checked when set. */
export type FakeFlowEdge = Partial<FlowEdgeRecord> & { source: string; target: string };

/** What the fake store serves; specs keep one object and mutate it between runs. */
export interface FakeFlowWorld {
  /** Every node, for the lookups by trigger type. */
  initialNodes: FakeFlowNode[];
  /** Nodes by id, for the node an edge leads to. */
  nodesById: Record<string, FakeFlowNode>;
  /** Edges by `${sourceId}|${handle}` ('' when the handle is null). */
  edgesBySourceAndHandle: Record<string, FakeFlowEdge[]>;
}

/** Mirrors the flow condition of the real store; edges of the specs without a flow only name their resource, if any. */
function sameFlow(row: { flowId?: number | null; resourceId?: number | null }, node: FlowNodeRecord): boolean {
  if (row.flowId != null) return row.flowId === node.flowId;
  if (node.resourceId == null) return row.flowId === undefined;
  return row.resourceId === undefined || row.resourceId === node.resourceId;
}

const isEnabled = (node: FakeFlowNode) => node.flow?.enabled ?? true;
const isEnabledGlobal = (node: FakeFlowNode) => node.resourceId == null && isEnabled(node);
const isEnabledResourceNode = (node: FakeFlowNode) => node.resourceId != null && isEnabled(node);

const asReceiver = (node: FakeFlowNode): LinkReceiver => ({
  node,
  flow: {
    id: node.flowId,
    name: node.flow?.name ?? `Flow ${node.flowId}`,
    enabled: node.flow?.enabled ?? true,
    paused: node.flow?.paused ?? false,
  },
});

/** An in-memory FlowTriggerStore whose methods are jest mocks, so specs can assert and override them. */
export function createFakeFlowTriggerStore(world: FakeFlowWorld) {
  const byType = (type: string) => world.initialNodes.filter((node) => node.type === type);
  return {
    findOutgoingEdges: jest.fn(async (node: FlowNodeRecord, outputHandle: string) => {
      // Like the real store: null-handle edges (the `${id}|` bucket) are the default output.
      const buckets = [
        `${node.id}|${outputHandle}`,
        ...(outputHandle === DEFAULT_OUTPUT_HANDLE ? [`${node.id}|`] : []),
      ];
      const edges = new Set(buckets.flatMap((key) => world.edgesBySourceAndHandle[key] ?? []));
      // Edges without owner fields belong to whatever canvas asks for them.
      return [...edges].filter((edge) => sameFlow(edge, node)) as FlowEdgeRecord[];
    }),
    findNodeOnCanvasOf: jest.fn(async (node: FlowNodeRecord, nodeId: string) => {
      const target = world.nodesById[nodeId];
      return target && sameFlow(target, node) ? target : null;
    }),
    findTriggerNodes: jest.fn(async (type: string) => byType(type).filter(isEnabled)),
    findTriggerNode: jest.fn(
      async (id: string) => world.initialNodes.find((node) => node.id === id && isEnabled(node)) ?? null,
    ),
    findTriggerNodesForResource: jest.fn(async (resourceId: number, type: string) =>
      byType(type).filter(
        (node) => (isEnabledResourceNode(node) && node.resourceId === resourceId) || isEnabledGlobal(node),
      ),
    ),
    findVariableTriggerNodes: jest.fn(async (resourceId: number | null, flowId?: number | null) =>
      byType(ResourceFlowNodeType.INPUT_VARIABLE_CHANGED).filter((node) =>
        flowId != null
          ? node.flowId === flowId && isEnabled(node)
          : isEnabledGlobal(node) ||
            (isEnabledResourceNode(node) && (resourceId === null || node.resourceId === resourceId)),
      ),
    ),
    findLinkReceiver: jest.fn(async (flowId: number, nodeId: string) => {
      const node = world.nodesById[nodeId];
      return node && node.flowId === flowId && node.type === ResourceFlowNodeType.LINK_IN ? asReceiver(node) : null;
    }),
    findLinkReceiversByName: jest.fn(async (resourceId: number, name: string) =>
      byType(ResourceFlowNodeType.LINK_IN)
        .filter((node) => node.resourceId === resourceId && (node.data as { name?: string }).name === name)
        .map(asReceiver),
    ),
    findStoppedReceivers: jest.fn(async (): Promise<string[]> => []),
    findButton: jest.fn(
      async (resourceId: number, buttonId: string) =>
        world.initialNodes.find(
          (node) =>
            node.resourceId === resourceId &&
            isEnabled(node) &&
            node.type === ResourceFlowNodeType.INPUT_BUTTON &&
            node.id === buttonId,
        ) ?? null,
    ),
    findButtons: jest.fn(async (resourceIds: readonly number[]) =>
      world.initialNodes.filter(
        (node) =>
          node.resourceId !== null &&
          resourceIds.includes(node.resourceId) &&
          isEnabled(node) &&
          node.type === ResourceFlowNodeType.INPUT_BUTTON,
      ),
    ),
    findPluginTriggerPage: jest.fn(async (type: string, afterNodeId: string | undefined, limit: number) =>
      byType(type)
        .filter((node) => afterNodeId === undefined || node.id > afterNodeId)
        .filter(isEnabled)
        .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .slice(0, limit),
    ),
    findInactivityTargets: jest.fn(async () => []),
    findHeartbeatNodes: jest.fn(async () =>
      byType(ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT)
        .filter(isEnabled)
        .map((node) => ({ node, paused: node.flow?.paused ?? false })),
    ),
    findTestTriggerNodes: jest.fn(async () => []),
    findResource: jest.fn(async (resourceId: number) => ({
      id: resourceId,
      name: `Resource ${resourceId}`,
      type: ResourceType.Machine,
      accessOnly: false,
      metadata: { zone: 'A' } as Record<string, unknown> | null,
    })),
  } satisfies FlowTriggerStore;
}

export type FakeFlowTriggerStore = ReturnType<typeof createFakeFlowTriggerStore>;
