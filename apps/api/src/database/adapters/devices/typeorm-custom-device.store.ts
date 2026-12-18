import type { CustomDeviceKind, CustomDeviceRecord } from '@attraccess/application-models';
import { CustomDevice } from '@attraccess/database-entities';
import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { isUUID } from 'class-validator';
import type { Repository } from 'typeorm';
import type { CustomDeviceInput, CustomDeviceStore } from '../../../devices/custom/custom-device-store.port';

const toRecord = ({ id, kind, name, definition, createdAt, updatedAt }: CustomDevice): CustomDeviceRecord => ({
  id,
  kind,
  name,
  definition,
  createdAt,
  updatedAt,
});

@Injectable()
export class TypeOrmCustomDeviceStore implements CustomDeviceStore {
  constructor(@InjectRepository(CustomDevice) private readonly devices: Repository<CustomDevice>) {}

  async list(kind?: CustomDeviceKind): Promise<CustomDeviceRecord[]> {
    const where = kind === undefined ? {} : { kind };
    return (await this.devices.find({ where, order: { name: 'ASC', id: 'ASC' } })).map(toRecord);
  }

  async find(id: string): Promise<CustomDeviceRecord | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    return device ? toRecord(device) : null;
  }

  async create(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord> {
    return toRecord(await this.devices.save(this.devices.create({ id, ...input })));
  }

  async update(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    if (!device) return null;
    return toRecord(await this.devices.save(Object.assign(device, input)));
  }

  async delete(id: string): Promise<boolean> {
    if (!isUUID(id)) return false;
    return ((await this.devices.delete({ id })).affected ?? 0) > 0;
  }
}
