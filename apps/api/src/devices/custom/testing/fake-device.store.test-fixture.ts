import type { HttpDeviceDefinition, MqttDeviceDefinition, MqttDevicePicture } from '@attraccess/application-models';
import type { DeviceInput, DeviceStore, StoredDevice } from '../device-store.port';
import type { HttpDeviceStore } from '../http-device-store.port';
import type { MqttDeviceRecord, MqttDeviceStore } from '../mqtt-device-store.port';

/** In-memory device store for unit tests. */
export class FakeDeviceStore<Definition> implements DeviceStore<Definition> {
  readonly devices = new Map<string, StoredDevice<Definition>>();

  async list(): Promise<StoredDevice<Definition>[]> {
    return [...this.devices.values()].map((device) => structuredClone(device));
  }

  async find(id: string): Promise<StoredDevice<Definition> | null> {
    const device = this.devices.get(id);
    return device ? structuredClone(device) : null;
  }

  async create(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition>> {
    const now = new Date();
    this.devices.set(id, structuredClone({ id, ...input, createdAt: now, updatedAt: now }) as StoredDevice<Definition>);
    return (await this.find(id)) as StoredDevice<Definition>;
  }

  async update(id: string, input: DeviceInput<Definition>): Promise<StoredDevice<Definition> | null> {
    const device = this.devices.get(id);
    if (!device) return null;
    Object.assign(device, structuredClone(input), { updatedAt: new Date() });
    return this.find(id);
  }

  async delete(id: string): Promise<boolean> {
    return this.devices.delete(id);
  }
}

export class FakeHttpDeviceStore extends FakeDeviceStore<HttpDeviceDefinition> implements HttpDeviceStore {}

export class FakeMqttDeviceStore extends FakeDeviceStore<MqttDeviceDefinition> implements MqttDeviceStore {
  async setPicture(id: string, picture: MqttDevicePicture): Promise<void> {
    const device = this.devices.get(id);
    if (device) device.definition.picture = picture;
  }

  private readonly kept = new Map<string, string>();

  async keptBeside(): Promise<ReadonlyMap<string, string>> {
    return this.kept;
  }

  async setKeptBeside(id: string, other: string): Promise<void> {
    this.kept.set(id, other);
  }

  async findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]> {
    return [...this.devices.values()]
      .filter(({ definition }) => definition.serverId === serverId)
      .map(({ id, name }) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
}
