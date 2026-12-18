import type { MqttDeviceDefinition, MqttDeviceRecord } from '@attraccess/application-models';
import { MqttDevice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { MqttDeviceStore } from '../../../devices/custom/mqtt-device-store.port';
import { TypeOrmDeviceStoreBase } from './typeorm-device.store.base';

// inheritance: HTTP and MQTT devices share one lifecycle (storing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class TypeOrmMqttDeviceStore
  extends TypeOrmDeviceStoreBase<MqttDeviceDefinition, MqttDeviceRecord>
  implements MqttDeviceStore
{
  constructor(@InjectRepository(MqttDevice) private readonly mqttDevices: Repository<MqttDevice>) {
    super(mqttDevices);
  }

  async findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]> {
    const rows = await this.mqttDevices
      .createQueryBuilder('device')
      .select(['device.id', 'device.name'])
      .where("device.definition ->> 'serverId' = :serverId", { serverId: String(serverId) })
      .orderBy('device.name', 'ASC')
      .addOrderBy('device.id', 'ASC')
      .getMany();
    return rows.map(({ id, name }) => ({ id, name }));
  }
}
