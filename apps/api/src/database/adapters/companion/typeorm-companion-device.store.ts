import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CompanionDevice, ResourceFlowNode } from '@attraccess/database-entities';
import {
  ResourceFlowNodeType,
  type CompanionControlledResource,
  type CompanionDeviceChanges,
  type CompanionDeviceRecord,
} from '@attraccess/application-models';
import { Repository } from 'typeorm';
import { CompanionNameTakenError, type CompanionDeviceStore } from '../../../companion/companion-device.port';
import { COMPANION_PROVIDER } from '../../../companion/devices/companion-description';
import { isUniqueViolation } from '../../persistence-errors';

function toRecord(entity: CompanionDevice): CompanionDeviceRecord {
  return {
    id: entity.id,
    name: entity.name,
    tokenHash: entity.tokenHash,
    resources: (entity.resources ?? []).map((resource) => ({ ...resource })),
    locked: entity.locked,
    autoLogoffSeconds: entity.autoLogoffSeconds,
    lastConnection: entity.lastConnection,
    firstConnection: entity.firstConnection,
    appVersion: entity.appVersion,
  };
}

@Injectable()
export class TypeOrmCompanionDeviceStore implements CompanionDeviceStore {
  constructor(
    @InjectRepository(CompanionDevice) private readonly devices: Repository<CompanionDevice>,
    @InjectRepository(ResourceFlowNode) private readonly flowNodes: Repository<ResourceFlowNode>,
  ) {}

  async registerDevice(input: { name: string; tokenHash: string }): Promise<CompanionDeviceRecord> {
    const device = this.devices.create({ name: input.name, tokenHash: input.tokenHash });
    await this.devices.save(device);
    return toRecord(device);
  }

  async findDevice(id: number): Promise<CompanionDeviceRecord | null> {
    const device = await this.devices.findOne({ where: { id }, relations: { resources: true } });
    return device ? toRecord(device) : null;
  }

  async listDevices(): Promise<CompanionDeviceRecord[]> {
    return (await this.devices.find({ relations: { resources: true } })).map(toRecord);
  }

  async recordConnection(id: number, appVersion?: string): Promise<void> {
    await this.devices.update(id, { lastConnection: new Date(), ...(appVersion !== undefined && { appVersion }) });
  }

  async setLocked(id: number, locked: boolean): Promise<void> {
    await this.devices.update(id, { locked });
  }

  async updateDevice(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord> {
    // Without a field to set, TypeORM refuses the update.
    if (Object.values(changes).some((value) => value !== undefined)) {
      await this.devices.update(id, changes).catch((error: unknown) => {
        // The name is the only unique column.
        throw isUniqueViolation(error) ? new CompanionNameTakenError() : error;
      });
    }
    return toRecord(await this.devices.findOneOrFail({ where: { id } }));
  }

  async deleteDevice(id: number): Promise<void> {
    await this.devices.delete(id);
  }

  async findResourcesControlledBy(deviceId: number): Promise<CompanionControlledResource[]> {
    const nodes = await this.flowNodes
      .createQueryBuilder('node')
      .innerJoinAndSelect('node.resource', 'resource')
      .where('node.type = :type', { type: ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL })
      .andWhere("node.data ->> 'provider' = :provider", { provider: COMPANION_PROVIDER })
      .andWhere("node.data ->> 'deviceId' = :deviceId", { deviceId: String(deviceId) })
      .orderBy('resource.id', 'ASC')
      .getMany();

    const resources = new Map<number, CompanionControlledResource>();
    for (const { resource } of nodes)
      if (resource) resources.set(resource.id, { id: resource.id, name: resource.name });
    return [...resources.values()];
  }
}
