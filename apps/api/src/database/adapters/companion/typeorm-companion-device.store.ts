import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { CompanionDevice, ResourceFlowNode } from '@attraccess/database-entities';
import {
  ResourceFlowNodeType,
  type CameraAccess,
  type CompanionControlledResource,
  type CompanionDeviceChanges,
  type CompanionDeviceRecord,
} from '@attraccess/application-models';
import { IsNull, Repository } from 'typeorm';
import {
  CompanionNameTakenError,
  SessionChangeOverError,
  type CompanionDeviceStore,
  type CompanionSelfReport,
} from '../../../companion/companion-device.port';
import { COMPANION_PROVIDER } from '../../../companion/devices/companion-description';
import { isUniqueViolation } from '../../persistence-errors';
import { askForLock, locksAskedFor } from './session-change-locks';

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
    platform: entity.platform ?? null,
    canLock: entity.canLock ?? null,
    pinPhotos: entity.pinPhotos ?? null,
    cameraAccess: entity.cameraAccess ?? null,
  };
}

/**
 * An iPad during a session start or stop is in the state that change asked for. `asked` is read before the device: a
 * change that takes place in between is then seen twice, and not missed.
 */
const withLock = (device: CompanionDeviceRecord, asked: Map<number, boolean>): CompanionDeviceRecord => ({
  ...device,
  locked: asked.get(device.id) ?? device.locked,
});

@Injectable()
export class TypeOrmCompanionDeviceStore implements CompanionDeviceStore {
  constructor(
    @InjectRepository(CompanionDevice) private readonly devices: Repository<CompanionDevice>,
    @InjectRepository(ResourceFlowNode) private readonly flowNodes: Repository<ResourceFlowNode>,
  ) {}

  async registerDevice({
    name,
    tokenHash,
    platform,
  }: {
    name: string;
    tokenHash: string;
    platform?: string;
  }): Promise<CompanionDeviceRecord> {
    const device = this.devices.create({ name, tokenHash, platform: platform ?? null });
    await this.devices.save(device);
    return toRecord(device);
  }

  async findDevice(id: number): Promise<CompanionDeviceRecord | null> {
    const asked = await locksAskedFor(this.devices.manager);
    const device = await this.devices.findOne({ where: { id }, relations: { resources: true } });
    return device && withLock(toRecord(device), asked);
  }

  async listDevices(): Promise<CompanionDeviceRecord[]> {
    const asked = await locksAskedFor(this.devices.manager);
    return (await this.devices.find({ relations: { resources: true } })).map((device) =>
      withLock(toRecord(device), asked),
    );
  }

  async recordConnection(id: number, appVersion?: string, about: CompanionSelfReport = {}): Promise<void> {
    await this.devices.update(id, {
      lastConnection: new Date(),
      ...(appVersion !== undefined && { appVersion }),
      ...(about.platform !== undefined && { platform: about.platform }),
      ...(about.canLock !== undefined && { canLock: about.canLock }),
      ...(about.cameraAccess !== undefined && { cameraAccess: about.cameraAccess }),
    });
  }

  async setCanLock(id: number, canLock: boolean): Promise<void> {
    await this.devices.update(id, { canLock });
  }

  async setCameraAccess(id: number, cameraAccess: CameraAccess): Promise<void> {
    await this.devices.update(id, { cameraAccess });
  }

  async setPinPhotos(id: number, photos: boolean, onlyFirst: boolean): Promise<{ before: boolean | null } | null> {
    const possible = onlyFirst ? [null] : [null, !photos];
    // One of the statements finds the row as it is, whatever another API node does at the same time.
    for (const before of possible) {
      const { affected } = await this.devices.update({ id, pinPhotos: before ?? IsNull() }, { pinPhotos: photos });
      if (affected) return { before };
    }
    return null;
  }

  async setLocked(id: number, locked: boolean, sessionChangeId?: string): Promise<void> {
    if (sessionChangeId === undefined) {
      await this.devices.update(id, { locked, lockChangedAt: () => 'clock_timestamp()' });
      return;
    }
    if (!(await askForLock(this.devices.manager, sessionChangeId, id, locked))) throw new SessionChangeOverError();
  }

  async updateDevice(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord | null> {
    // Without a field to set, TypeORM refuses the update.
    if (Object.values(changes).some((value) => value !== undefined)) {
      await this.devices.update(id, changes).catch((error: unknown) => {
        // The name is the only unique column.
        throw isUniqueViolation(error) ? new CompanionNameTakenError() : error;
      });
    }
    return this.findDevice(id);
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
