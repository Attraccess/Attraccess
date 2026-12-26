import { Inject, Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, In, IsNull, Not } from 'typeorm';
import { Flow, ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import {
  ResourceFlowNodeType,
  type FlowCanvasInput,
  type FlowRecord,
  type FlowNodeRecord,
  type StoppedFlowRecord,
} from '@attraccess/application-models';
import { AUDIT_RECORDER, type AuditEvent, type AuditRecorder } from '../../../audit/recorder/audit-event';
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
} from '../../../resources/flows/flow-graph.port';
import { ScopedUnitOfWork, TransactionScope, UNIT_OF_WORK } from '../../unit-of-work';
import { toEdgeRecord, toFlowRecord, toNodeRecord } from './flow-mappers';
import { enabledResourceNodesWhere, NODE_ORDER } from './flow-node-queries';

/** Advisory lock namespace (first key of the two-key form) for the canvases of flows. */
const FLOW_CANVAS_LOCK = 584_302;

const ownerWhere = (owner: FlowOwnerRef) =>
  owner.scope === 'resource'
    ? ({ scope: 'resource', resourceId: owner.resourceId } as const)
    : ({ scope: 'global' } as const);

@Injectable()
export class TypeOrmFlowGraphStore implements FlowGraphStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(UNIT_OF_WORK) private readonly unitOfWork: ScopedUnitOfWork<EntityManager>,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
  ) {}

  private get nodes() {
    return this.dataSource.getRepository(ResourceFlowNode);
  }

  private get flows() {
    return this.dataSource.getRepository(Flow);
  }

  private managerFor(scope?: TransactionScope): EntityManager {
    return scope ? this.unitOfWork.handleOf(scope) : this.dataSource.manager;
  }

  private async loadCanvasWith(manager: EntityManager, flowId: number): Promise<FlowCanvas> {
    // One after the other: a transaction has a single connection.
    const nodes = await manager.find(ResourceFlowNode, { where: { flowId } });
    const edges = await manager.find(ResourceFlowEdge, { where: { flowId } });
    return { nodes: nodes.map(toNodeRecord), edges: edges.map(toEdgeRecord) };
  }

  loadCanvas(flowId: number): Promise<FlowCanvas> {
    return this.loadCanvasWith(this.dataSource.manager, flowId);
  }

  async findResourceNodes(
    resourceId: number,
    type: ResourceFlowNodeType,
    scope?: TransactionScope,
  ): Promise<FlowNodeRecord[]> {
    const where = enabledResourceNodesWhere(type, resourceId);
    const nodes = await this.managerFor(scope).find(ResourceFlowNode, { where, order: NODE_ORDER });
    return nodes.map(toNodeRecord);
  }

  async findNodesForResources(resourceIds: number[], type: ResourceFlowNodeType): Promise<FlowNodeRecord[]> {
    if (resourceIds.length === 0) return [];
    const where = enabledResourceNodesWhere(type, In(resourceIds));
    return (await this.nodes.find({ where, order: NODE_ORDER })).map(toNodeRecord);
  }

  private toLocation(node: ResourceFlowNode): FlowNodeLocation {
    const name = (node.data as { name?: unknown } | null)?.name;
    return {
      nodeId: node.id,
      nodeType: node.type,
      receiverName: node.type === ResourceFlowNodeType.LINK_IN && typeof name === 'string' ? name.trim() : null,
      flow: toFlowRecord(node.flow),
      resourceName: node.flow.resource?.name ?? null,
    };
  }

  async locateNodes(targets: Array<{ flowId: number; nodeId: string }>): Promise<FlowNodeLocation[]> {
    if (targets.length === 0) return [];
    const nodes = await this.nodes.find({
      where: targets.map((target) => ({ id: target.nodeId, flowId: target.flowId })),
      relations: { flow: { resource: true } },
    });
    const found = nodes.map((node) => this.toLocation(node));
    const flowIds = [...new Set(targets.map((target) => target.flowId))];
    const stopped = await this.stoppedReceivers({ id: In(flowIds) });
    const wanted = new Set(targets.map((target) => `${target.flowId}:${target.nodeId}`));
    return [...found, ...stopped.filter(({ flow, nodeId }) => wanted.has(`${flow.id}:${nodeId}`))];
  }

  /** The "Receive from flow" nodes of stopped flows: their rows are gone, the flow still knows them. */
  private async stoppedReceivers(
    where: FindOptionsWhere<Flow> | FindOptionsWhere<Flow>[],
  ): Promise<FlowNodeLocation[]> {
    const stopped = { stopped: Not(IsNull()) };
    const flows = await this.flows.find({
      where: Array.isArray(where) ? where.map((one) => ({ ...one, ...stopped })) : { ...where, ...stopped },
      relations: { resource: true },
      order: { id: 'ASC' },
    });
    return flows.flatMap((flow) =>
      (flow.stoppedInfo?.receivers ?? []).map(({ nodeId, name }) => ({
        nodeId,
        nodeType: ResourceFlowNodeType.LINK_IN,
        receiverName: name.trim(),
        flow: toFlowRecord(flow),
        resourceName: flow.resource?.name ?? null,
      })),
    );
  }

  async listLinkReceivers(filter: {
    resourceId?: number;
    global?: boolean;
    allResources?: boolean;
  }): Promise<FlowNodeLocation[]> {
    const flows: FindOptionsWhere<Flow>[] = [];
    if (filter.global) flows.push({ scope: 'global' });
    if (filter.allResources) flows.push({ scope: 'resource' });
    else if (filter.resourceId !== undefined) flows.push({ scope: 'resource', resourceId: filter.resourceId });
    if (flows.length === 0) return [];
    const nodes = await this.nodes.find({
      where: flows.map((flow) => ({ type: ResourceFlowNodeType.LINK_IN, flow })),
      relations: { flow: { resource: true } },
      order: { flowId: 'ASC', position: { y: 'ASC', x: 'ASC' }, id: 'ASC' },
    });
    return [...nodes.map((node) => this.toLocation(node)), ...(await this.stoppedReceivers(flows))];
  }

  private async loadEnabledCanvases(
    owner: FlowOwnerRef,
    scope: TransactionScope | undefined,
    options: { edges?: boolean },
  ): Promise<FlowWithCanvas[]> {
    const manager = this.managerFor(scope);
    const flows = await manager.find(Flow, { where: { enabled: true, ...ownerWhere(owner) }, order: { id: 'ASC' } });
    if (flows.length === 0) return [];
    const flowIds = flows.map((flow) => flow.id);
    // One after the other: a transaction has a single connection.
    const nodes = await manager.find(ResourceFlowNode, { where: { flowId: In(flowIds) } });
    const edges =
      options.edges === false ? [] : await manager.find(ResourceFlowEdge, { where: { flowId: In(flowIds) } });
    return flows.map((flow) => ({
      flow: toFlowRecord(flow),
      canvas: {
        nodes: nodes.filter((node) => node.flowId === flow.id).map(toNodeRecord),
        edges: edges.filter((edge) => edge.flowId === flow.id).map(toEdgeRecord),
      },
    }));
  }

  loadEnabledGlobalCanvases(scope?: TransactionScope, options: { edges?: boolean } = {}): Promise<FlowWithCanvas[]> {
    return this.loadEnabledCanvases({ scope: 'global' }, scope, options);
  }

  loadEnabledResourceCanvases(resourceId: number): Promise<FlowWithCanvas[]> {
    return this.loadEnabledCanvases({ scope: 'resource', resourceId }, undefined, {});
  }

  /**
   * Node and edge ids are global. Called after deleting the saving flow's own rows: any id still present belongs
   * to another flow, and saving it would move it out of its owner.
   */
  private async assertIdsNotOwnedElsewhere(manager: EntityManager, canvas: FlowCanvasInput): Promise<void> {
    const nodeIds = canvas.nodes.map((node) => node.id);
    const edgeIds = canvas.edges.map((edge) => edge.id);
    const nodes =
      nodeIds.length > 0
        ? await manager.find(ResourceFlowNode, { where: { id: In(nodeIds) }, select: { id: true } })
        : [];
    const edges =
      edgeIds.length > 0
        ? await manager.find(ResourceFlowEdge, { where: { id: In(edgeIds) }, select: { id: true } })
        : [];
    if (nodes.length === 0 && edges.length === 0) return;
    throw new FlowCanvasIdConflictError(
      nodes.map((node) => node.id),
      edges.map((edge) => edge.id),
    );
  }

  async findIdsOwnedElsewhere(
    flowId: number,
    { nodeIds, edgeIds }: { nodeIds: string[]; edgeIds: string[] },
  ): Promise<{ nodeIds: string[]; edgeIds: string[] }> {
    const manager = this.dataSource.manager;
    const where = { id: In(nodeIds), flowId: Not(flowId) };
    const nodes = nodeIds.length > 0 ? await manager.find(ResourceFlowNode, { where, select: { id: true } }) : [];
    const edges =
      edgeIds.length > 0
        ? await manager.find(ResourceFlowEdge, {
            where: { id: In(edgeIds), flowId: Not(flowId) },
            select: { id: true },
          })
        : [];
    return { nodeIds: nodes.map((node) => node.id), edgeIds: edges.map((edge) => edge.id) };
  }

  replaceCanvas(
    flowId: number,
    canvas: FlowCanvasInput,
    audit: CanvasAuditFactory,
    options: ReplaceCanvasOptions = {},
  ): Promise<{ previous: FlowCanvas; saved: FlowCanvas } | null> {
    return this.unitOfWork.run(async (scope) => {
      const manager = this.unitOfWork.handleOf(scope);
      // Two saves of one canvas must not interleave their delete and insert (the second delete cannot see the first
      // save's new rows), so they queue on an advisory lock of the flow until the first transaction ends.
      await this.lockCanvas(manager, flowId);
      const flow = await manager.findOne(Flow, {
        where: { id: flowId },
        select: { id: true, resourceId: true, stopped: true, editorMode: true },
      });
      if (!flow) return null;
      await options.assertMayWrite?.(scope);
      const previous = await this.loadCanvasWith(manager, flowId);

      // Delete the existing rows first (cascading handles relationships), then check the new ids.
      await manager.delete(ResourceFlowNode, { flowId });
      await manager.delete(ResourceFlowEdge, { flowId });
      await this.assertIdsNotOwnedElsewhere(manager, canvas);

      const newNodes = canvas.nodes.map((nodeData) => {
        const node = new ResourceFlowNode();
        node.id = nodeData.id;
        node.type = nodeData.type as ResourceFlowNodeType;
        node.position = { x: nodeData.position.x, y: nodeData.position.y };
        node.data = nodeData.data || {};
        node.resourceId = flow.resourceId;
        node.flowId = flowId;
        return node;
      });
      const newEdges = canvas.edges.map((edgeData) => {
        const edge = new ResourceFlowEdge();
        edge.id = edgeData.id;
        edge.source = edgeData.source;
        edge.sourceHandle = edgeData.sourceHandle;
        edge.target = edgeData.target;
        edge.targetHandle = edgeData.targetHandle;
        edge.resourceId = flow.resourceId;
        edge.flowId = flowId;
        return edge;
      });
      const savedNodes = await manager.save(ResourceFlowNode, newNodes);
      const savedEdges = await manager.save(ResourceFlowEdge, newEdges);
      const saved = { nodes: savedNodes.map(toNodeRecord), edges: savedEdges.map(toEdgeRecord) };

      if (flow.editorMode === 'simple' && options.fitsSimpleMode && !options.fitsSimpleMode(saved)) {
        await manager.update(Flow, { id: flowId }, { editorMode: 'advanced' });
      }

      // The saved canvas takes the place of one that waited for its repair.
      await manager.update(Flow, { id: flowId, stopped: Not(IsNull()) }, { stopped: null });

      const event = audit(previous, flow.stopped);
      if (event) await this.audit.record(event, scope);

      return { previous, saved };
    });
  }

  private async lockCanvas(manager: EntityManager, flowId: number): Promise<void> {
    await manager.query('SELECT pg_advisory_xact_lock($1, $2)', [FLOW_CANVAS_LOCK, flowId]);
  }

  async setAdvancedMode(flowId: number): Promise<void> {
    await this.flows.update({ id: flowId }, { editorMode: 'advanced' });
  }

  setSimpleModeIfFits(flowId: number, fits: (canvas: FlowCanvas) => boolean): Promise<boolean> {
    return this.unitOfWork.run(async (scope) => {
      const manager = this.unitOfWork.handleOf(scope);
      await this.lockCanvas(manager, flowId);
      if (!fits(await this.loadCanvasWith(manager, flowId))) return false;
      await manager.update(Flow, { id: flowId }, { editorMode: 'simple' });
      return true;
    });
  }

  async listFlows(owner: FlowOwnerRef): Promise<FlowSummary[]> {
    const where = ownerWhere(owner);
    const flows = await this.flows.find({
      where,
      order: owner.scope === 'global' ? { name: 'ASC', id: 'ASC' } : { id: 'ASC' },
    });
    if (flows.length === 0) return [];
    const counts: Array<{ flowId: number; count: string | number }> = await this.nodes
      .createQueryBuilder('node')
      .select('node.flowId', 'flowId')
      .addSelect('COUNT(*)', 'count')
      .where('node.flowId IN (:...flowIds)', { flowIds: flows.map((flow) => flow.id) })
      .groupBy('node.flowId')
      .getRawMany();
    const countByFlow = new Map(counts.map((row) => [Number(row.flowId), Number(row.count)]));
    return flows.map((flow) => ({ ...toFlowRecord(flow), nodeCount: countByFlow.get(flow.id) ?? 0 }));
  }

  async findFlow(flowId: number, owner: FlowOwnerRef): Promise<FlowRecord | null> {
    const flow = await this.flows.findOne({ where: { id: flowId, ...ownerWhere(owner) } });
    return flow ? toFlowRecord(flow) : null;
  }

  private async findStoppedWith(manager: EntityManager, flowId: number): Promise<StoppedFlowRecord | null> {
    const flow = await manager.findOne(Flow, { where: { id: flowId }, select: { id: true, stopped: true } });
    return flow?.stopped ?? null;
  }

  findStopped(flowId: number): Promise<StoppedFlowRecord | null> {
    return this.findStoppedWith(this.dataSource.manager, flowId);
  }

  async createFlow(draft: FlowDraft, owner: FlowOwnerRef): Promise<FlowRecord> {
    const flow = this.flows.create({ ...draft, resourceId: null, ...ownerWhere(owner) });
    return toFlowRecord(await this.flows.save(flow));
  }

  async updateFlow(flow: Omit<FlowDraft, 'editorMode'> & { id: number }): Promise<FlowRecord> {
    await this.flows.update({ id: flow.id }, { name: flow.name, description: flow.description, enabled: flow.enabled });
    return toFlowRecord(await this.flows.findOneByOrFail({ id: flow.id }));
  }

  deleteFlow(
    flowId: number,
    audit: (canvas: FlowCanvas, stopped: StoppedFlowRecord | null) => AuditEvent,
  ): Promise<boolean> {
    return this.unitOfWork.run(async (scope) => {
      const manager = this.unitOfWork.handleOf(scope);
      const canvas = await this.loadCanvasWith(manager, flowId);
      const stopped = await this.findStoppedWith(manager, flowId);
      const deleted = await manager.delete(Flow, { id: flowId });
      // A concurrent delete got there first and recorded it.
      if (!deleted.affected) return false;
      await this.audit.record(audit(canvas, stopped), scope);
      return true;
    });
  }
}
