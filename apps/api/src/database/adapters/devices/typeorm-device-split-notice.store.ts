import { DeviceSplitNotice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { DeviceSplit, DeviceSplitNoticeStore } from '../../../devices/split-notice/device-split-notice.port';

@Injectable()
export class TypeOrmDeviceSplitNoticeStore implements DeviceSplitNoticeStore {
  constructor(@InjectRepository(DeviceSplitNotice) private readonly notices: Repository<DeviceSplitNotice>) {}

  async list(): Promise<DeviceSplit[]> {
    const rows = await this.notices.find({ order: { id: 'ASC' } });
    return rows.map(({ name, httpDeviceId, mqttDeviceId, otherMqttDeviceIds, unresolvedNodes }) => ({
      name,
      httpDeviceId,
      mqttDeviceId,
      otherMqttDeviceIds,
      unresolvedNodes,
    }));
  }

  async clear(): Promise<void> {
    await this.notices.clear();
  }
}
