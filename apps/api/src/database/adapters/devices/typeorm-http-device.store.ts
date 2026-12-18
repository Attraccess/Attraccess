import type { HttpDeviceDefinition, HttpDeviceRecord } from '@attraccess/application-models';
import { HttpDevice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { HttpDeviceStore } from '../../../devices/custom/http-device-store.port';
import { TypeOrmDeviceStoreBase } from './typeorm-device.store.base';

// inheritance: HTTP and MQTT devices share one lifecycle (storing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class TypeOrmHttpDeviceStore
  extends TypeOrmDeviceStoreBase<HttpDeviceDefinition, HttpDeviceRecord>
  implements HttpDeviceStore
{
  constructor(@InjectRepository(HttpDevice) devices: Repository<HttpDevice>) {
    super(devices);
  }
}
