import { ResourceFlowNode } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { DEVICE_NODE_TYPES } from '../../../devices/flow/device-node-kind';
import type { DeviceFlowLookup, SavedDeviceNode } from '../../../devices/directory/device-flow-lookup.port';

@Injectable()
export class TypeOrmDeviceFlowLookup implements DeviceFlowLookup {
  constructor(@InjectRepository(ResourceFlowNode) private readonly nodes: Repository<ResourceFlowNode>) {}

  async findDeviceNodes({
    provider,
    deviceId,
    resourceId,
  }: Parameters<DeviceFlowLookup['findDeviceNodes']>[0]): Promise<SavedDeviceNode[]> {
    const query = this.nodes
      .createQueryBuilder('node')
      .innerJoin('node.flow', 'flow')
      .leftJoin('flow.resource', 'resource')
      .addSelect(['flow.id', 'flow.name', 'flow.enabled', 'flow.scope', 'flow.resourceId'])
      .addSelect(['resource.id', 'resource.name'])
      .where('node.type IN (:...types)', { types: DEVICE_NODE_TYPES })
      .orderBy('flow.id', 'ASC')
      .addOrderBy('node.id', 'ASC');
    if (provider !== undefined) query.andWhere("node.data ->> 'provider' = :provider", { provider });
    if (deviceId !== undefined) query.andWhere("node.data ->> 'deviceId' = :deviceId", { deviceId });
    if (resourceId !== undefined) query.andWhere('flow.resourceId = :resourceId', { resourceId });
    return (await query.getMany()).map(({ id, type, data, flow }) => ({
      id,
      type,
      data: data ?? {},
      flow: {
        id: flow.id,
        name: flow.name,
        enabled: flow.enabled,
        scope: flow.scope,
        resourceId: flow.resourceId,
        resourceName: flow.resource?.name ?? null,
      },
    }));
  }
}
