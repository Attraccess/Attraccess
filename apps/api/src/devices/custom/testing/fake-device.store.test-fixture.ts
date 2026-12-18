import type {
  HttpDeviceDefinition,
  HttpDeviceRecord,
  MqttDeviceDefinition,
  MqttDeviceRecord,
} from '@attraccess/application-models';
import type { DeviceInput, DeviceStore, StoredDevice } from '../device-store.port';
import type { HttpDeviceStore } from '../http-device-store.port';
import type { MqttDeviceStore } from '../mqtt-device-store.port';

/** In-memory device store for unit tests. */
export class FakeDeviceStore<Definition, Stored extends StoredDevice<Definition>> implements DeviceStore<
  Definition,
  Stored
> {
  readonly devices = new Map<string, Stored>();

  async list(): Promise<Stored[]> {
    return [...this.devices.values()].map((device) => structuredClone(device));
  }

  async find(id: string): Promise<Stored | null> {
    const device = this.devices.get(id);
    return device ? structuredClone(device) : null;
  }

  async create(id: string, input: DeviceInput<Definition>): Promise<Stored> {
    const now = new Date();
    this.devices.set(id, structuredClone({ id, ...input, createdAt: now, updatedAt: now }) as Stored);
    return (await this.find(id)) as Stored;
  }

  async update(id: string, input: DeviceInput<Definition>): Promise<Stored | null> {
    const device = this.devices.get(id);
    if (!device) return null;
    Object.assign(device, structuredClone(input), { updatedAt: new Date() });
    return this.find(id);
  }

  async delete(id: string): Promise<boolean> {
    return this.devices.delete(id);
  }
}

export class FakeHttpDeviceStore
  extends FakeDeviceStore<HttpDeviceDefinition, HttpDeviceRecord>
  implements HttpDeviceStore {}

export class FakeMqttDeviceStore
  extends FakeDeviceStore<MqttDeviceDefinition, MqttDeviceRecord>
  implements MqttDeviceStore
{
  async findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]> {
    return [...this.devices.values()]
      .filter(({ definition }) => definition.serverId === serverId)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
