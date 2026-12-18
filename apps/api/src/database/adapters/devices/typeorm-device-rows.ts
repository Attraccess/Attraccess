import { isUUID } from 'class-validator';
import type { DeepPartial, Repository } from 'typeorm';
import type { DeviceInput, DeviceStore, StoredDevice } from '../../../devices/custom/device-store.port';

/**
 * The rows of one table of devices: HTTP devices and MQTT devices each have their own table and so their own
 * repository. Each store builds one of these and hands its work to it.
 */
export class TypeOrmDeviceRows<Definition> implements DeviceStore<Definition> {
  constructor(private readonly devices: Repository<StoredDevice<Definition>>) {}

  async list(): Promise<StoredDevice<Definition>[]> {
    return (await this.devices.find({ order: { name: 'ASC', id: 'ASC' } })).map(recordOf);
  }

  async find(id: string): Promise<StoredDevice<Definition> | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    return device ? recordOf(device) : null;
  }

  async create(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition>> {
    return recordOf(
      await this.devices.save(this.devices.create({ id, ...input } as DeepPartial<StoredDevice<Definition>>)),
    );
  }

  async update(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition> | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    if (!device) return null;
    return recordOf(await this.devices.save(Object.assign(device, input)));
  }

  async delete(id: string): Promise<boolean> {
    if (!isUUID(id)) return false;
    return ((await this.devices.delete({ id })).affected ?? 0) > 0;
  }
}

/** A plain record, not the entity: nothing outside the store sees TypeORM. */
function recordOf<Definition>({ id, name, definition, createdAt, updatedAt }: StoredDevice<Definition>) {
  return { id, name, definition, createdAt, updatedAt };
}
