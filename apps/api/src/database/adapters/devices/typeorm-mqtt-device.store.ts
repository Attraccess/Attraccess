import type { MqttDeviceDefinition, MqttDevicePicture } from '@attraccess/application-models';
import { MqttDevice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { DeviceInput } from '../../../devices/custom/device-store.port';
import type { MqttDeviceRecord, MqttDeviceStore } from '../../../devices/custom/mqtt-device-store.port';
import { TypeOrmDeviceRows } from './typeorm-device-rows';

@Injectable()
export class TypeOrmMqttDeviceStore implements MqttDeviceStore {
  private readonly rows: TypeOrmDeviceRows<MqttDeviceDefinition>;

  constructor(@InjectRepository(MqttDevice) private readonly devices: Repository<MqttDevice>) {
    this.rows = new TypeOrmDeviceRows(devices);
  }

  list(): Promise<MqttDeviceRecord[]> {
    return this.rows.list();
  }

  find(id: string): Promise<MqttDeviceRecord | null> {
    return this.rows.find(id);
  }

  create(id: string, input: DeviceInput<MqttDeviceDefinition>): Promise<MqttDeviceRecord> {
    return this.rows.create(id, input);
  }

  update(id: string, input: DeviceInput<MqttDeviceDefinition>): Promise<MqttDeviceRecord | null> {
    return this.rows.update(id, input);
  }

  delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }

  async setPicture(id: string, picture: MqttDevicePicture): Promise<void> {
    await this.devices.query(
      `UPDATE "mqtt_device" SET "definition" = jsonb_set("definition", '{picture}', $2::jsonb) WHERE "id" = $1`,
      [id, JSON.stringify(picture)],
    );
  }

  async keptBeside(): Promise<ReadonlyMap<string, string>> {
    const rows = await this.devices.find({ select: { id: true, keptBeside: true } });
    return new Map(rows.flatMap(({ id, keptBeside }) => (keptBeside ? [[id, keptBeside] as const] : [])));
  }

  async setKeptBeside(id: string, other: string): Promise<void> {
    await this.devices.update({ id }, { keptBeside: other });
  }

  async findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]> {
    const rows = await this.devices
      .createQueryBuilder('device')
      .select(['device.id', 'device.name'])
      .where("device.definition ->> 'serverId' = :serverId", { serverId: String(serverId) })
      .orderBy('device.name', 'ASC')
      .addOrderBy('device.id', 'ASC')
      .getMany();
    return rows.map(({ id, name }) => ({ id, name }));
  }
}
