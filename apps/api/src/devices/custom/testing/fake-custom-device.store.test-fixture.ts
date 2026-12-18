import type { CustomDeviceKind, CustomDeviceRecord } from '@attraccess/application-models';
import type { CustomDeviceInput, CustomDeviceStore } from '../custom-device-store.port';

/** In-memory CustomDeviceStore for unit tests. */
export class FakeCustomDeviceStore implements CustomDeviceStore {
  readonly devices = new Map<string, CustomDeviceRecord>();

  /** The kind of every list asked for (undefined: all), so tests see that a kind is not filtered from all devices. */
  readonly listed: (CustomDeviceKind | undefined)[] = [];

  async list(kind?: CustomDeviceKind): Promise<CustomDeviceRecord[]> {
    this.listed.push(kind);
    return [...this.devices.values()]
      .filter((device) => kind === undefined || device.kind === kind)
      .map((device) => structuredClone(device));
  }

  async find(id: string): Promise<CustomDeviceRecord | null> {
    const device = this.devices.get(id);
    return device ? structuredClone(device) : null;
  }

  async create(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord> {
    const now = new Date();
    this.devices.set(id, structuredClone({ id, ...input, createdAt: now, updatedAt: now }));
    return (await this.find(id)) as CustomDeviceRecord;
  }

  async update(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord | null> {
    const device = this.devices.get(id);
    if (!device) return null;
    Object.assign(device, structuredClone(input), { updatedAt: new Date() });
    return this.find(id);
  }

  async delete(id: string): Promise<boolean> {
    return this.devices.delete(id);
  }
}
