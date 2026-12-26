import { ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import type {
  FlowCanvasInput,
  FlowEdgeRecord,
  FlowNodeRecord,
  FlowRecord,
  FlowResourceRecord,
  StoppedFlowRecord,
} from '@attraccess/application-models';
import type { AuditEvent } from '../../../audit/recorder/audit-event';
import {
  FlowCanvasIdConflictError,
  type CanvasAuditFactory,
  type FlowCanvas,
  type FlowDraft,
  type FlowNodeLocation,
  type FlowGraphStore,
  type FlowOwnerRef,
  type FlowSummary,
  type FlowWithCanvas,
  type ReplaceCanvasOptions,
} from '../flow-graph.port';
import type { FlowResourceDirectory } from '../flow-resource-directory.port';

const ownedBy = (flow: FlowRecord, owner: FlowOwnerRef) =>
  flow.scope === owner.scope && (owner.scope === 'global' || flow.resourceId === owner.resourceId);

/**
 * An in-memory FlowGraphStore. Replacing a canvas mimics the adapter's atomicity: the audit event is built and
 * "recorded" before anything is committed, and a failure (id conflict, throwing `onAudit`) leaves the state as it was.
 */
export class FakeFlowGraphStore implements FlowGraphStore {
  nodes: FlowNodeRecord[] = [];
  edges: FlowEdgeRecord[] = [];
  flows: FlowRecord[] = [];
  /** Every audit event the store recorded, in order. */
  auditEvents: AuditEvent[] = [];
  /** Runs when an audit event is recorded; throw to abort the surrounding write. */
  onAudit?: (event: AuditEvent) => void;
  /** Throws while a canvas is written, after the previous one was read. */
  failWrite?: Error;
  private nextFlowId = 1;

  /** Every call, by method name, for specs that count queries. */
  calls: string[] = [];

  /** The first flow of a resource, created when it has none. */
  resourceFlow(resourceId: number): FlowRecord {
    return (
      this.flows.find((flow) => flow.resourceId === resourceId) ??
      this.addFlow({ name: 'Main flow', scope: 'resource', resourceId })
    );
  }

  /** Rows given a `resourceId` only go into that resource's flow; rows of a global flow name its `flowId`. */
  private ownerOf(partial: { flowId?: number; resourceId?: number | null }) {
    if (partial.flowId !== undefined) {
      const flow = this.flows.find(({ id }) => id === partial.flowId);
      return { flowId: partial.flowId, resourceId: partial.resourceId ?? flow?.resourceId ?? null };
    }
    const resourceId = partial.resourceId as number;
    return { flowId: this.resourceFlow(resourceId).id, resourceId };
  }

  addNode(partial: Partial<FlowNodeRecord> & Pick<FlowNodeRecord, 'id' | 'type'>): FlowNodeRecord {
    const node: FlowNodeRecord = {
      position: { x: 0, y: 0 },
      data: {},
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...partial,
      ...this.ownerOf(partial),
    };
    this.nodes.push(node);
    return node;
  }

  addEdge(partial: Partial<FlowEdgeRecord> & Pick<FlowEdgeRecord, 'id' | 'source' | 'target'>): FlowEdgeRecord {
    const edge: FlowEdgeRecord = {
      sourceHandle: null,
      targetHandle: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...partial,
      ...this.ownerOf(partial),
    };
    this.edges.push(edge);
    return edge;
  }

  addFlow(partial: Partial<FlowRecord> & Pick<FlowRecord, 'name'>): FlowRecord {
    const flow: FlowRecord = {
      id: this.nextFlowId++,
      description: null,
      enabled: true,
      editorMode: 'advanced',
      scope: 'global',
      resourceId: null,
      stopped: null,
      createdAt: new Date(0),
      updatedAt: new Date(0),
      ...partial,
    };
    this.flows.push(flow);
    return flow;
  }

  private canvasOf(flowId: number): FlowCanvas {
    return {
      nodes: this.nodes.filter((node) => node.flowId === flowId),
      edges: this.edges.filter((edge) => edge.flowId === flowId),
    };
  }

  async loadCanvas(flowId: number): Promise<FlowCanvas> {
    this.calls.push('loadCanvas');
    return this.canvasOf(flowId);
  }

  private enabledFlowIds(): Set<number> {
    return new Set(this.flows.filter((flow) => flow.enabled).map((flow) => flow.id));
  }

  async findResourceNodes(resourceId: number, type: ResourceFlowNodeType): Promise<FlowNodeRecord[]> {
    this.calls.push('findResourceNodes');
    const enabled = this.enabledFlowIds();
    return this.nodes.filter(
      (node) => node.resourceId === resourceId && node.type === type && enabled.has(node.flowId),
    );
  }

  async findNodesForResources(resourceIds: number[], type: ResourceFlowNodeType): Promise<FlowNodeRecord[]> {
    this.calls.push('findNodesForResources');
    const enabled = this.enabledFlowIds();
    return this.nodes.filter(
      (node) => resourceIds.includes(node.resourceId as number) && node.type === type && enabled.has(node.flowId),
    );
  }

  private locationOf(node: FlowNodeRecord): FlowNodeLocation | null {
    const flow = this.flows.find(({ id }) => id === node.flowId);
    if (!flow) return null;
    const name = (node.data as { name?: unknown }).name;
    return {
      nodeId: node.id,
      nodeType: node.type,
      receiverName: node.type === ResourceFlowNodeType.LINK_IN && typeof name === 'string' ? name : null,
      flow,
      resourceName: flow.resourceId === null ? null : `Resource ${flow.resourceId}`,
    };
  }

  async locateNodes(targets: Array<{ flowId: number; nodeId: string }>): Promise<FlowNodeLocation[]> {
    this.calls.push('locateNodes');
    return targets.flatMap(({ flowId, nodeId }) => {
      const node = this.nodes.find((candidate) => candidate.id === nodeId && candidate.flowId === flowId);
      return node ? [this.locationOf(node) as FlowNodeLocation] : [];
    });
  }

  async listLinkReceivers(filter: {
    resourceId?: number;
    global?: boolean;
    allResources?: boolean;
  }): Promise<FlowNodeLocation[]> {
    this.calls.push('listLinkReceivers');
    return this.nodes
      .filter((node) => node.type === ResourceFlowNodeType.LINK_IN)
      .flatMap((node) => {
        const flow = this.flows.find(({ id }) => id === node.flowId);
        const wanted =
          (filter.global && flow?.scope === 'global') ||
          (flow?.scope === 'resource' && (filter.allResources || flow.resourceId === filter.resourceId));
        const location = wanted ? this.locationOf(node) : null;
        return location ? [location] : [];
      });
  }

  private enabledCanvases(owner: FlowOwnerRef): FlowWithCanvas[] {
    return this.flows
      .filter((flow) => flow.enabled && ownedBy(flow, owner))
      .sort((a, b) => a.id - b.id)
      .map((flow) => ({ flow, canvas: this.canvasOf(flow.id) }));
  }

  async loadEnabledGlobalCanvases(): Promise<FlowWithCanvas[]> {
    this.calls.push('loadEnabledGlobalCanvases');
    return this.enabledCanvases({ scope: 'global' });
  }

  async loadEnabledResourceCanvases(resourceId: number): Promise<FlowWithCanvas[]> {
    this.calls.push('loadEnabledResourceCanvases');
    return this.enabledCanvases({ scope: 'resource', resourceId });
  }

  private record(event: AuditEvent): void {
    this.onAudit?.(event);
    this.auditEvents.push(event);
  }

  async findIdsOwnedElsewhere(flowId: number, ids: { nodeIds: string[]; edgeIds: string[] }) {
    this.calls.push('findIdsOwnedElsewhere');
    return {
      nodeIds: ids.nodeIds.filter((id) => this.nodes.some((node) => node.id === id && node.flowId !== flowId)),
      edgeIds: ids.edgeIds.filter((id) => this.edges.some((edge) => edge.id === id && edge.flowId !== flowId)),
    };
  }

  async replaceCanvas(
    flowId: number,
    input: FlowCanvasInput,
    audit: CanvasAuditFactory,
    options: ReplaceCanvasOptions = {},
  ) {
    this.calls.push('replaceCanvas');
    const flow = this.flows.find(({ id }) => id === flowId);
    if (!flow) return null;
    await options.assertMayWrite?.({ isOpen: true, afterCommit: () => undefined });
    const previous = this.canvasOf(flowId);
    if (this.failWrite) throw this.failWrite;
    const rest = {
      nodes: this.nodes.filter((node) => node.flowId !== flowId),
      edges: this.edges.filter((edge) => edge.flowId !== flowId),
    };
    const nodeIds = input.nodes.map((node) => node.id).filter((id) => rest.nodes.some((node) => node.id === id));
    const edgeIds = input.edges.map((edge) => edge.id).filter((id) => rest.edges.some((edge) => edge.id === id));
    if (nodeIds.length > 0 || edgeIds.length > 0) throw new FlowCanvasIdConflictError(nodeIds, edgeIds);

    const columns = { resourceId: flow.resourceId, flowId };
    const stamp = new Date();
    const savedNodes: FlowNodeRecord[] = input.nodes.map((node) => ({
      id: node.id,
      type: node.type as ResourceFlowNodeType,
      position: { x: node.position.x, y: node.position.y },
      data: node.data || {},
      createdAt: stamp,
      updatedAt: stamp,
      ...columns,
    }));
    const savedEdges: FlowEdgeRecord[] = input.edges.map((edge) => ({
      ...edge,
      createdAt: stamp,
      updatedAt: stamp,
      ...columns,
    }));
    const event = audit(previous, this.stopped.get(flowId) ?? null);
    if (event) this.record(event);
    // Commit only now: nothing above may leave a trace when it throws.
    this.nodes = [...rest.nodes, ...savedNodes];
    this.edges = [...rest.edges, ...savedEdges];
    flow.stopped = null;
    this.stopped.delete(flowId);
    const saved = { nodes: savedNodes, edges: savedEdges };
    if (flow.editorMode === 'simple' && options.fitsSimpleMode && !options.fitsSimpleMode(saved)) {
      flow.editorMode = 'advanced';
    }
    return { previous, saved };
  }

  async listFlows(owner: FlowOwnerRef): Promise<FlowSummary[]> {
    return this.flows
      .filter((flow) => ownedBy(flow, owner))
      .map((flow) => ({ ...flow, nodeCount: this.canvasOf(flow.id).nodes.length }));
  }

  async findFlow(flowId: number, owner: FlowOwnerRef): Promise<FlowRecord | null> {
    const flow = this.flows.find((candidate) => candidate.id === flowId && ownedBy(candidate, owner));
    return flow ? { ...flow } : null;
  }

  /** What the store holds of stopped flows, by flow ID. */
  stopped = new Map<number, StoppedFlowRecord>();

  async findStopped(flowId: number): Promise<StoppedFlowRecord | null> {
    return this.stopped.get(flowId) ?? null;
  }

  async createFlow(draft: FlowDraft, owner: FlowOwnerRef): Promise<FlowRecord> {
    return this.addFlow({
      ...draft,
      scope: owner.scope,
      resourceId: owner.scope === 'resource' ? owner.resourceId : null,
    });
  }

  async updateFlow(flow: Omit<FlowDraft, 'editorMode'> & { id: number }): Promise<FlowRecord> {
    const index = this.flows.findIndex(({ id }) => id === flow.id);
    const { name, description, enabled } = flow;
    this.flows[index] = { ...this.flows[index], name, description, enabled };
    return this.flows[index];
  }

  async setAdvancedMode(flowId: number): Promise<void> {
    const flow = this.flows.find(({ id }) => id === flowId);
    if (flow) flow.editorMode = 'advanced';
  }

  async setSimpleModeIfFits(flowId: number, fits: (canvas: FlowCanvas) => boolean): Promise<boolean> {
    const flow = this.flows.find(({ id }) => id === flowId);
    if (!flow || !fits(this.canvasOf(flowId))) return false;
    flow.editorMode = 'simple';
    return true;
  }

  async deleteFlow(
    flowId: number,
    audit: (canvas: FlowCanvas, stopped: StoppedFlowRecord | null) => AuditEvent,
  ): Promise<boolean> {
    const index = this.flows.findIndex(({ id }) => id === flowId);
    if (index < 0) return false;
    this.record(audit(this.canvasOf(flowId), this.stopped.get(flowId) ?? null));
    this.flows.splice(index, 1);
    this.nodes = this.nodes.filter((node) => node.flowId !== flowId);
    this.edges = this.edges.filter((edge) => edge.flowId !== flowId);
    return true;
  }
}

/** In-memory resources and meters of the flow editor. */
export class FakeFlowResourceDirectory implements FlowResourceDirectory {
  resources = new Map<number, FlowResourceRecord>();
  meters = new Map<number, number[]>();
  /** Rejects the next meter lookup. */
  meterError?: Error;
  meterLookups = 0;

  addResource(id: number, partial: Partial<FlowResourceRecord> = {}): FlowResourceRecord {
    const resource = {
      id,
      name: `Resource ${id}`,
      type: ResourceType.Machine,
      accessOnly: false,
      metadata: null,
      ...partial,
    };
    this.resources.set(id, resource);
    return resource;
  }

  async find(resourceId: number): Promise<FlowResourceRecord | null> {
    return this.resources.get(resourceId) ?? null;
  }

  async meterIds(resourceId: number): Promise<number[]> {
    this.meterLookups++;
    if (this.meterError) {
      const error = this.meterError;
      this.meterError = undefined;
      throw error;
    }
    return [...(this.meters.get(resourceId) ?? [])];
  }
}
