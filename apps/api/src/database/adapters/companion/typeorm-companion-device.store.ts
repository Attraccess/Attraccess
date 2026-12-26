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
import {
  CompanionNameTakenError,
  SessionChangeOverError,
  type CompanionDeviceStore,
  type CompanionSelfReport,
} from '../../../companion/companion-device.port';
import { isIpad } from '../../../companion/ipad';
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
    platform: entity.platform ?? null,
    canLock: entity.canLock ?? null,
  };
}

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
    const device = await this.devices.findOne({ where: { id }, relations: { resources: true } });
    return device ? (await this.withSessionChanges([toRecord(device)]))[0] : null;
  }

  async listDevices(): Promise<CompanionDeviceRecord[]> {
    return this.withSessionChanges((await this.devices.find({ relations: { resources: true } })).map(toRecord));
  }

  async recordConnection(id: number, appVersion?: string, about: CompanionSelfReport = {}): Promise<void> {
    await this.devices.update(id, {
      lastConnection: new Date(),
      ...(appVersion !== undefined && { appVersion }),
      ...(about.platform !== undefined && { platform: about.platform }),
      ...(about.canLock !== undefined && { canLock: about.canLock }),
    });
  }

  async setCanLock(id: number, canLock: boolean): Promise<void> {
    await this.devices.update(id, { canLock });
  }

  async setLocked(id: number, locked: boolean, sessionChangeId?: string): Promise<void> {
    if (sessionChangeId === undefined) {
      await this.devices.update(id, { locked });
      return;
    }
    // One statement, so that parallel branches of a flow do not overwrite each other's locks.
    const [, changed] = await this.devices.query(
      `UPDATE "resource_usage_lifecycle_attempt"
       SET "companionLocks" = "companionLocks" || jsonb_build_object($2::text,
         jsonb_build_object('locked', $3::boolean, 'at', extract(epoch FROM clock_timestamp())))
       WHERE "id" = $1`,
      [sessionChangeId, String(id), locked],
    );
    if (changed === 0) throw new SessionChangeOverError();
  }

  /** The lock state iPads are in while a session start or stop asked for another one: the newest one counts. */
  private async withSessionChanges(devices: CompanionDeviceRecord[]): Promise<CompanionDeviceRecord[]> {
    if (!devices.some(({ platform }) => isIpad(platform))) return devices;
    const asked: Array<{ deviceId: string; locked: boolean }> = await this.devices.query(
      `SELECT "lock".key AS "deviceId", ("lock".value ->> 'locked')::boolean AS "locked"
       FROM "resource_usage_lifecycle_attempt" "attempt", jsonb_each("attempt"."companionLocks") "lock"
       ORDER BY ("lock".value ->> 'at')::numeric ASC`,
    );
    const newest = new Map(asked.map(({ deviceId, locked }) => [Number(deviceId), locked]));
    return devices.map((device) => ({ ...device, locked: newest.get(device.id) ?? device.locked }));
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
