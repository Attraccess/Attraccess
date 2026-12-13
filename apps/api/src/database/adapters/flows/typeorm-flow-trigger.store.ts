import { Inject, Injectable, Optional } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, EntityManager, FindOptionsWhere, IsNull, Not } from 'typeorm';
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
  type FlowTriggerStore,
  type InactivityTarget,
  type LinkReceiver,
  type LinkReceiverSearch,
} from '../../../resources/flows/flow-trigger-store.port';
import { managerFor } from '../resources/persistence-context';
import { activeUsageSql } from '../usage/active-usage-queries';
import {
  enabledGlobalNodesWhere,
  enabledResourceNodesWhere,
  NODE_ORDER,
  resourceAndGlobalNodesWhere,
  resourceOwnAndGlobalNodesWhere,
} from './flow-node-queries';
import { toEdgeRecord, toFlowResourceRecord, toNodeRecord } from './flow-mappers';

@Injectable()
export class TypeOrmFlowTriggerStore implements FlowTriggerStore {
  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    @Optional() @Inject(UNIT_OF_WORK) private readonly unitOfWork?: ScopedUnitOfWork<EntityManager>,
  ) {}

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
    return nodes.map(toNodeRecord);
  }

  async findTriggerNode(id: string): Promise<FlowNodeRecord | null> {
    const node = await this.nodes.findOne({ where: { id, flow: { enabled: true } } });
    return node && toNodeRecord(node);
  }

  async findTriggerNodesForResource(
    resourceId: number,
    type: string,
    context?: TransactionContext,
  ): Promise<FlowNodeRecord[]> {
    const nodes = await this.manager(context)
      .getRepository(ResourceFlowNode)
      .find({ where: resourceOwnAndGlobalNodesWhere(resourceId, type) });
    return nodes.map(toNodeRecord);
  }

  async findVariableTriggerNodes(resourceId: number | null, flowId?: number | null): Promise<FlowNodeRecord[]> {
    const type = ResourceFlowNodeType.INPUT_VARIABLE_CHANGED;
    if (flowId != null) {
      const nodes = await this.nodes.find({ where: { type, flowId, flow: { enabled: true } } });
      return nodes.map(toNodeRecord);
    }
    const nodes = await this.nodes.find({
      where: [enabledResourceNodesWhere(type, resourceId ?? undefined), enabledGlobalNodesWhere(type)],
    });
    return nodes.map(toNodeRecord);
  }

  private toLinkReceiver(node: ResourceFlowNode): LinkReceiver {
    const { id, name, enabled } = node.flow;
    return { node: toNodeRecord(node), flow: { id, name, enabled } };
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

  async findButton(resourceId: number, buttonId: string): Promise<FlowNodeRecord | null> {
    const button = await this.nodes.findOne({
      where: { id: buttonId, ...enabledResourceNodesWhere(ResourceFlowNodeType.INPUT_BUTTON, resourceId) },
    });
    return button ? toNodeRecord(button) : null;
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
      .andWhere('flow.enabled = :enabled', { enabled: true });
    if (afterNodeId) {
      query.andWhere('node.id > :lastId', { lastId: afterNodeId });
    }
    const nodes = await query.orderBy('node.id', 'ASC').limit(limit).getMany();
    return nodes.map(toNodeRecord);
  }

  async findInactivityTargets(): Promise<InactivityTarget[]> {
    const type = ResourceFlowNodeType.INPUT_RESOURCE_ACTIVITY_NO_ACTIVITY;
    const resourceNodes = await this.nodes
      .createQueryBuilder('node')
      .innerJoin('node.flow', 'flow', "flow.enabled = :enabled AND flow.scope = 'resource'", { enabled: true })
      .innerJoin(ResourceUsage, 'usage', `usage.resourceId = node.resourceId AND ${activeUsageSql('usage')}`)
      .where('node.type = :type', { type })
      .distinct(true)
      .getMany();
    const pairs = resourceNodes.map((node) => ({ node: toNodeRecord(node), resourceId: node.resourceId as number }));

    const globalNodes = await this.nodes.find({ where: enabledGlobalNodesWhere(type) });
    if (globalNodes.length > 0) {
      const active: Array<{ resourceId: number }> = await this.dataSource.manager
        .createQueryBuilder(ResourceUsage, 'usage')
        .select('usage.resourceId', 'resourceId')
        .where(activeUsageSql('usage'))
        .distinct(true)
        .getRawMany();
      for (const node of globalNodes) {
        for (const { resourceId } of active) {
          pairs.push({ node: toNodeRecord(node), resourceId: Number(resourceId) });
        }
      }
    }
    return pairs;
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
