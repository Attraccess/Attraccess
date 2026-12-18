import type { HttpDeviceDefinition } from '@attraccess/application-models';
import { HttpDevice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import type { DeviceInput } from '../../../devices/custom/device-store.port';
import type { HttpDeviceRecord, HttpDeviceStore } from '../../../devices/custom/http-device-store.port';
import { TypeOrmDeviceRows } from './typeorm-device-rows';

@Injectable()
export class TypeOrmHttpDeviceStore implements HttpDeviceStore {
  private readonly rows: TypeOrmDeviceRows<HttpDeviceDefinition>;

  constructor(@InjectRepository(HttpDevice) devices: Repository<HttpDevice>) {
    this.rows = new TypeOrmDeviceRows(devices);
  }

  list(): Promise<HttpDeviceRecord[]> {
    return this.rows.list();
  }

  find(id: string): Promise<HttpDeviceRecord | null> {
    return this.rows.find(id);
  }

  create(id: string, input: DeviceInput<HttpDeviceDefinition>): Promise<HttpDeviceRecord> {
    return this.rows.create(id, input);
  }

  update(id: string, input: DeviceInput<HttpDeviceDefinition>): Promise<HttpDeviceRecord | null> {
    return this.rows.update(id, input);
  }

  delete(id: string): Promise<boolean> {
    return this.rows.delete(id);
  }
}
