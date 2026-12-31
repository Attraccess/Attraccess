import type { StoppedDeviceNode } from '@attraccess/application-models';
import { Flow, ResourceFlowNode } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { DEVICE_NODE_TYPES } from '../../../devices/flow/device-node-kind';
import type { DeviceFlowLookup, SavedDeviceNode } from '../../../devices/directory/device-flow-lookup.port';

type Query = Parameters<DeviceFlowLookup['findDeviceNodes']>[0];

/** The flows of a deleted resource stay in the database, and the join finds no such resource. */
const NOT_OF_A_DELETED_RESOURCE = '(flow.resourceId IS NULL OR resource.id IS NOT NULL)';

const flowOf = (flow: Flow, stopped: boolean): SavedDeviceNode['flow'] => ({
  id: flow.id,
  name: flow.name,
  enabled: flow.enabled,
  stopped,
  scope: flow.scope,
  resourceId: flow.resourceId,
  resourceName: flow.resource?.name ?? null,
});

@Injectable()
export class TypeOrmDeviceFlowLookup implements DeviceFlowLookup {
  constructor(
    @InjectRepository(ResourceFlowNode) private readonly nodes: Repository<ResourceFlowNode>,
    @InjectRepository(Flow) private readonly flows: Repository<Flow>,
  ) {}

  async findDeviceNodes(query: Query): Promise<SavedDeviceNode[]> {
    const [saved, stopped] = await Promise.all([this.savedNodes(query), this.nodesOfStoppedFlows(query)]);
    return [...saved, ...stopped].sort((a, b) => a.flow.id - b.flow.id);
  }

  private async savedNodes({ provider, deviceId, resourceId }: Query): Promise<SavedDeviceNode[]> {
    const query = this.nodes
      .createQueryBuilder('node')
      .innerJoin('node.flow', 'flow')
      .leftJoin('flow.resource', 'resource')
      .addSelect(['flow.id', 'flow.name', 'flow.enabled', 'flow.scope', 'flow.resourceId'])
      .addSelect(['resource.id', 'resource.name'])
      .where('node.type IN (:...types)', { types: DEVICE_NODE_TYPES })
      .andWhere(NOT_OF_A_DELETED_RESOURCE)
      .orderBy('flow.id', 'ASC')
      .addOrderBy('node.id', 'ASC');
    if (provider !== undefined) query.andWhere("node.data ->> 'provider' = :provider", { provider });
    if (deviceId !== undefined) query.andWhere("node.data ->> 'deviceId' = :deviceId", { deviceId });
    if (resourceId !== undefined) query.andWhere('flow.resourceId = :resourceId', { resourceId });
    return (await query.getMany()).map(({ id, type, data, flow }) => ({
      id,
      type,
      data: data ?? {},
      flow: flowOf(flow, false),
    }));
  }

  /** The rows of their nodes are gone; the flow still knows what it uses. Its old canvas is large and stays out. */
  private async nodesOfStoppedFlows({ provider, deviceId, resourceId }: Query): Promise<SavedDeviceNode[]> {
    const query = this.flows
      .createQueryBuilder('flow')
      .leftJoin('flow.resource', 'resource')
      .select(['flow.id', 'flow.name', 'flow.enabled', 'flow.scope', 'flow.resourceId'])
      .addSelect(['resource.id', 'resource.name'])
      .addSelect(`flow.stopped -> 'deviceNodes'`, 'deviceNodes')
      .where('flow.stopped IS NOT NULL')
      .andWhere(NOT_OF_A_DELETED_RESOURCE)
      .orderBy('flow.id', 'ASC');
    if (resourceId !== undefined) query.andWhere('flow.resourceId = :resourceId', { resourceId });
    const { entities, raw } = await query.getRawAndEntities<{ deviceNodes: StoppedDeviceNode[] | null }>();
    const isAsked = ({ data }: StoppedDeviceNode) =>
      (provider === undefined || data.provider === provider) && (deviceId === undefined || data.deviceId === deviceId);
    return entities.flatMap((flow, index) =>
      (raw[index].deviceNodes ?? [])
        .filter(isAsked)
        .map(({ nodeId, type, data }) => ({ id: nodeId, type, data, flow: flowOf(flow, true) })),
    );
  }
}
