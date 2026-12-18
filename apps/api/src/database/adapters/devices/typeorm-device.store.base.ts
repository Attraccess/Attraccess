import { isUUID } from 'class-validator';
import type { DeepPartial, Repository } from 'typeorm';
import type { DeviceInput, DeviceStore, StoredDevice } from '../../../devices/custom/device-store.port';

/** The part of the HTTP and MQTT device entities that the stores use. */
type DeviceRow<Definition> = StoredDevice<Definition>;

/** What HTTP devices and MQTT devices share in storing: each kind has its own table and so its own repository. */
// inheritance: HTTP and MQTT devices share one lifecycle (storing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
export abstract class TypeOrmDeviceStoreBase<
  Definition,
  Record extends StoredDevice<Definition>,
> implements DeviceStore<Definition, Record> {
  protected constructor(protected readonly devices: Repository<DeviceRow<Definition>>) {}

  protected toRecord({ id, name, definition, createdAt, updatedAt }: DeviceRow<Definition>): Record {
    return { id, name, definition, createdAt, updatedAt } as Record;
  }

  async list(): Promise<Record[]> {
    return (await this.devices.find({ order: { name: 'ASC', id: 'ASC' } })).map((row) => this.toRecord(row));
  }

  async find(id: string): Promise<Record | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    return device ? this.toRecord(device) : null;
  }

  async create(id: string, input: DeviceInput<Definition>): Promise<Record> {
    return this.toRecord(
      await this.devices.save(this.devices.create({ id, ...input } as DeepPartial<DeviceRow<Definition>>)),
    );
  }

  async update(id: string, input: DeviceInput<Definition>): Promise<Record | null> {
    const device = isUUID(id) ? await this.devices.findOneBy({ id }) : null;
    if (!device) return null;
    return this.toRecord(await this.devices.save(Object.assign(device, input)));
  }

  async delete(id: string): Promise<boolean> {
    if (!isUUID(id)) return false;
    return ((await this.devices.delete({ id })).affected ?? 0) > 0;
  }
}
