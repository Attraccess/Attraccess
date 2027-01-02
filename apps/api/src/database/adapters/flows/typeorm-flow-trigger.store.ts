import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, In, IsNull, Not } from 'typeorm';
import { Flow, Resource, ResourceFlowEdge, ResourceFlowNode, ResourceUsage } from '@attraccess/database-entities';
import {
  ResourceFlowNodeType,
  type FlowEdgeRecord,
  type FlowNodeRecord,
  type FlowResourceRecord,
} from '@attraccess/application-models';
import type { TransactionContext } from '../../transaction-context';
import { ScopedUnitOfWork, UNIT_OF_WORK } from '../../unit-of-work';
import {
  DEFAULT_OUTPUT_HANDLE,
  type FlowButton,
  type FlowTriggerStore,
  type HeartbeatNode,
  type InactivityTarget,
  type LinkReceiver,
  type LinkReceiverSearch,
} from '../../../resources/flows/flow-trigger-store.port';
import { managerFor } from '../resources/persistence-context';
import {
  FLOW_EDIT_LEASE_STORE,
  type FlowEditLeaseStore,
} from '../../../resources/flows/edit-session/flow-edit-lease.port';
import { testTriggerCandidates } from '../../../resources/flows/edit-session/test-draft';
import { activeUsageSql } from '../usage/active-usage-queries';
import {
  enabledGlobalNodesWhere,
  enabledResourceNodesWhere,
  NODE_ORDER,
  NOT_PAUSED_SQL,
  notPaused,
  resourceAndGlobalNodesWhere,
  resourceOwnAndGlobalNodesWhere,
} from './flow-node-queries';
import { toEdgeRecord, toFlowResourceRecord, toNodeRecord } from './flow-mappers';

const BUTTON = ResourceFlowNodeType.INPUT_BUTTON;

/** What a button list shows of a node; see {@link FlowButton}. */
function toFlowButton(node: FlowNodeRecord): FlowButton {
  const label = node.data?.label;
  return {
    id: node.id,
    type: node.type,
    position: { x: node.position.x, y: node.position.y },
    data: typeof label === 'string' ? { label } : {},
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
    resourceId: node.resourceId,
    flowId: node.flowId,
  };
}

/** Someone edits the flow: its edit lease lasts beyond now (see `notPaused`). */
const isPaused = (editLeaseUntil: Date | null | undefined, now = new Date()): boolean =>
  !!editLeaseUntil && editLeaseUntil.getTime() > now.getTime();

@Injectable()
export class TypeOrmFlowTriggerStore implements FlowTriggerStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Inject(FLOW_EDIT_LEASE_STORE) private readonly leases: FlowEditLeaseStore,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

  /**
   * The nodes of the unsaved canvases that tests in the flow editor wait with. A paused flow has no saved triggers;
   * while its editor tests, these stand in for them (see `FlowTestRun`).
   */
  private async testNodes(context?: TransactionContext): Promise<FlowNodeRecord[]> {
    const armed = await this.leases.armedTests(new Date(), context);
    return armed.flatMap(testTriggerCandidates);
  }

  async findTestTriggerNodes(type: string): Promise<FlowNodeRecord[]> {
    return (await this.testNodes()).filter((node) => node.type === type);
  }

  private manager(context?: TransactionContext): EntityManager {
    return managerFor(context, this.dataSource.manager, this.unitOfWork);
  }

  private get nodes() {
    return this.dataSource.getRepository(ResourceFlowNode);
  }

  async findOutgoingEdges(
    node: FlowNodeRecord,
    outputHandle: string,
    context?: TransactionContext,
  ): Promise<FlowEdgeRecord[]> {
    // A JavaScript caller can still pass no handle; TypeORM would drop that condition and match every edge.
    const handle = outputHandle ?? DEFAULT_OUTPUT_HANDLE;
    const onHandle = (sourceHandle: string | ReturnType<typeof IsNull>): FindOptionsWhere<ResourceFlowEdge> => ({
      source: node.id,
      sourceHandle,
      flowId: node.flowId,
    });
    // Edges saved without a handle are the default output.
    const where = handle === DEFAULT_OUTPUT_HANDLE ? [onHandle(handle), onHandle(IsNull())] : onHandle(handle);
    const edges = await this.manager(context).getRepository(ResourceFlowEdge).find({ where });
    return edges.map(toEdgeRecord);
  }

  async findNodeOnCanvasOf(
    node: FlowNodeRecord,
    nodeId: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord | null> {
    const target = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .findOne({ where: { id: nodeId, flowId: node.flowId } });
    return target ? toNodeRecord(target) : null;
  }

  async findTriggerNodes(type: string, context?: TransactionContext): Promise<FlowNodeRecord[]> {
    const nodes = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .find({ where: resourceAndGlobalNodesWhere(type) });
    const tests = (await this.testNodes(context)).filter((node) => node.type === type);
    return [...nodes.map(toNodeRecord), ...tests];
  }

  async findTriggerNode(id: string): Promise<FlowNodeRecord | null> {
    const node = await this.nodes.findOne({ where: { id, flow: { enabled: true, editLeaseUntil: notPaused() } } });
    if (node) return toNodeRecord(node);
    return (await this.testNodes()).find((candidate) => candidate.id === id) ?? null;
  }

  async findTriggerNodesForResource(
    resourceId: number,
    type: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord[]> {
    const nodes = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .find({ where: resourceOwnAndGlobalNodesWhere(resourceId, type) });
    const tests = (await this.testNodes(context)).filter(
      (node) => node.type === type && (node.resourceId === null || node.resourceId === resourceId),
    );
    return [...nodes.map(toNodeRecord), ...tests];
  }

  async findVariableTriggerNodes(resourceId: number | null, flowId?: number | null): Promise<FlowNodeRecord[]> {
    const type = ResourceFlowNodeType.INPUT_VARIABLE_CHANGED;
    const tests = (await this.testNodes()).filter(
      (node) =>
        node.type === type &&
        (flowId != null
          ? node.flowId === flowId
          : node.resourceId === null || resourceId === null || node.resourceId === resourceId),
    );
    if (flowId != null) {
      const nodes = await this.nodes.find({
        where: { type, flowId, flow: { enabled: true, editLeaseUntil: notPaused() } },
      });
      return [...nodes.map(toNodeRecord), ...tests];
    }
    const nodes = await this.nodes.find({
      where: [enabledResourceNodesWhere(type, resourceId ?? undefined), enabledGlobalNodesWhere(type)],
    });
    return [...nodes.map(toNodeRecord), ...tests];
  }

  private toLinkReceiver(node: ResourceFlowNode): LinkReceiver {
    const { id, name, enabled, editLeaseUntil } = node.flow;
    return { node: toNodeRecord(node), flow: { id, name, enabled, paused: isPaused(editLeaseUntil) } };
  }

  async findLinkReceiver(flowId: number, nodeId: string, context?: TransactionContext): Promise<LinkReceiver | null> {
    const node = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .findOne({ where: { id: nodeId, flowId, type: ResourceFlowNodeType.LINK_IN }, relations: { flow: true } });
    return node ? this.toLinkReceiver(node) : null;
  }

  async findLinkReceiversByName(
    resourceId: number,
    name: string,
    context?: TransactionContext,
  ): Promise<LinkReceiver[]> {
    // The name lives in the node's JSON data, so the names are compared after the read.
    const nodes = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .find({
        where: { resourceId, type: ResourceFlowNodeType.LINK_IN, flow: { scope: 'resource' } },
        relations: { flow: true },
        order: NODE_ORDER,
      });
    return nodes
      .filter((node) => (node.data as { name?: string } | null)?.name?.trim() === name)
      .map((n) => this.toLinkReceiver(n));
  }

  async findStoppedReceivers(target: LinkReceiverSearch, context?: TransactionContext): Promise<string[]> {
    const where: FindOptionsWhere<Flow> =
      'flowId' in target ? { id: target.flowId } : { scope: 'resource', resourceId: target.resourceId };
    const flows = await this.manager(context)
      .getRepository(Flow)
      .find({ where: { ...where, stopped: Not(IsNull()) }, order: { id: 'ASC' } });
    const isMeant = ({ nodeId, name }: { nodeId: string; name: string }) =>
      'flowId' in target ? nodeId === target.nodeId : name.trim() === target.name;
    return flows.filter((flow) => flow.stoppedInfo?.receivers.some(isMeant)).map((flow) => flow.name);
  }

  /** The buttons of the tests that wait, of these resources. */
  private async testButtons(resourceIds: ReadonlySet<number>): Promise<FlowNodeRecord[]> {
    return (await this.testNodes()).filter(
      (node) => node.type === BUTTON && node.resourceId !== null && resourceIds.has(node.resourceId),
    );
  }

  async findButton(resourceId: number, buttonId: string): Promise<FlowNodeRecord | null> {
    const button = await this.nodes.findOne({
      where: { id: buttonId, ...enabledResourceNodesWhere(BUTTON, resourceId) },
    });
    if (button) return toNodeRecord(button);
    return (await this.testButtons(new Set([resourceId]))).find((node) => node.id === buttonId) ?? null;
  }

  async findButtons(resourceIds: readonly number[]): Promise<FlowButton[]> {
    if (resourceIds.length === 0) return [];
    const saved = (
      await this.nodes.find({ where: enabledResourceNodesWhere(BUTTON, In([...resourceIds])), order: NODE_ORDER })
    ).map(toNodeRecord);
    // Saved first, as `findButton` looks them up first; a test's canvas never takes a node id of another flow.
    const savedIds = new Set(saved.map((node) => node.id));
    const tested = (await this.testButtons(new Set(resourceIds))).filter((node) => !savedIds.has(node.id));
    return [...saved, ...tested].map(toFlowButton);
  }

  /**
   * One page of plugin trigger nodes of enabled flows. A single query with a plain LIMIT, since a relation filter plus
   * `take` makes TypeORM paginate in two queries.
   */
  async findPluginTriggerPage(type: string, afterNodeId: string | undefined, limit: number): Promise<FlowNodeRecord[]> {
    const query = this.nodes
      .createQueryBuilder('node')
      .innerJoin('node.flow', 'flow')
      .where('node.type = :type', { type })
      .andWhere('flow.enabled = :enabled', { enabled: true })
      .andWhere(NOT_PAUSED_SQL('flow'), { pausedAt: new Date() });
    if (afterNodeId) {
      query.andWhere('node.id > :lastId', { lastId: afterNodeId });
    }
    const nodes = await query.orderBy('node.id', 'ASC').limit(limit).getMany();
    return nodes.map(toNodeRecord);
  }

  async findInactivityTargets(): Promise<InactivityTarget[]> {
    const type = ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY;
    // Paused flows too, marked: they keep their schedule while someone edits them.
    const resourceNodes = await this.nodes
      .createQueryBuilder('node')
      .innerJoinAndSelect('node.flow', 'flow', `flow.enabled = :enabled AND flow.scope = 'resource'`, { enabled: true })
      .innerJoin(ResourceUsage, 'usage', `usage.resourceId = node.resourceId AND ${activeUsageSql('usage')}`)
      .where('node.type = :type', { type })
      .distinct(true)
      .getMany();
    const pairs: InactivityTarget[] = resourceNodes.map((node) => ({
      node: toNodeRecord(node),
      resourceId: node.resourceId as number,
      paused: isPaused(node.flow.editLeaseUntil),
    }));

    const globalNodes = await this.nodes.find({
      where: { type, flow: { enabled: true, scope: 'global' } },
      relations: { flow: true },
    });
    if (globalNodes.length > 0) {
      const active: Array<{ resourceId: number }> = await this.dataSource.manager
        .createQueryBuilder(ResourceUsage, 'usage')
        .select('usage.resourceId', 'resourceId')
        .where(activeUsageSql('usage'))
        .distinct(true)
        .getRawMany();
      for (const node of globalNodes) {
        const paused = isPaused(node.flow.editLeaseUntil);
        for (const { resourceId } of active) {
          pairs.push({ node: toNodeRecord(node), resourceId: Number(resourceId), paused });
        }
      }
    }
    return pairs;
  }

  async findHeartbeatNodes(): Promise<HeartbeatNode[]> {
    const nodes = await this.nodes.find({
      where: { type: ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_HEARTBEAT, flow: { enabled: true } },
      relations: { flow: true },
    });
    return nodes.map((node) => ({ node: toNodeRecord(node), paused: isPaused(node.flow.editLeaseUntil) }));
  }

  async findResource(resourceId: number, context?: TransactionContext): Promise<FlowResourceRecord | null> {
    const resource = await this.manager(context)
      .getRepository(Resource)
      // Only the columns a flow reads: a trigger runs often and must not load the documentation markdown.
      .findOne({
        select: { id: true, name: true, type: true, accessOnly: true, metadata: true },
        where: { id: resourceId },
      });
    return resource ? toFlowResourceRecord(resource) : null;
  }
}
