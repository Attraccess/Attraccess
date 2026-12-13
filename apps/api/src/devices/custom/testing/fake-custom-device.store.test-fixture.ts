import type { CustomDeviceRecord } from '@attraccess/application-models';
import type { CustomDeviceInput, CustomDeviceStore } from '../custom-device-store.port';

/** In-memory CustomDeviceStore for unit tests. */
export class FakeCustomDeviceStore implements CustomDeviceStore {
  readonly devices = new Map<string, CustomDeviceRecord>();

  async list(): Promise<CustomDeviceRecord[]> {
    return [...this.devices.values()].map((device) => structuredClone(device));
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
