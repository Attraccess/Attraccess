import type {
  CameraAccess,
  CompanionControlledResource,
  CompanionDeviceChanges,
  CompanionDeviceRecord,
} from '@attraccess/application-models';
import {
  CompanionNameTakenError,
  SessionChangeOverError,
  type CompanionDeviceStore,
  type CompanionSelfReport,
} from './companion-device.port';

/** In-memory CompanionDeviceStore for unit tests. */
export class FakeCompanionDeviceStore implements CompanionDeviceStore {
  readonly devices = new Map<number, CompanionDeviceRecord>();
  readonly controlledResources = new Map<number, CompanionControlledResource[]>();
  /** The session changes under way, with the locks they asked for. */
  readonly sessionChanges = new Map<string, Map<number, boolean>>();
  private nextId = 1;

  async registerDevice(input: { name: string; tokenHash: string; platform?: string }): Promise<CompanionDeviceRecord> {
    const now = new Date();
    const device: CompanionDeviceRecord = {
      id: this.nextId++,
      name: input.name,
      tokenHash: input.tokenHash,
      resources: [],
      locked: false,
      autoLogoffSeconds: 30,
      lastConnection: now,
      firstConnection: now,
      appVersion: null,
      platform: input.platform ?? null,
      canLock: null,
      pinPhotos: null,
      cameraAccess: null,
    };
    this.devices.set(device.id, device);
    return { ...device };
  }

  async findDevice(id: number): Promise<CompanionDeviceRecord | null> {
    const device = this.devices.get(id);
    return device ? this.asItIs(device) : null;
  }

  async listDevices(): Promise<CompanionDeviceRecord[]> {
    return [...this.devices.values()].map((device) => this.asItIs(device));
  }

  async recordConnection(id: number, appVersion?: string, about: CompanionSelfReport = {}): Promise<void> {
    const device = this.devices.get(id);
    if (!device) return;
    device.lastConnection = new Date();
    if (appVersion !== undefined) device.appVersion = appVersion;
    if (about.platform !== undefined) device.platform = about.platform;
    if (about.canLock !== undefined) device.canLock = about.canLock;
    if (about.cameraAccess !== undefined) device.cameraAccess = about.cameraAccess;
  }

  async setCanLock(id: number, canLock: boolean): Promise<void> {
    const device = this.devices.get(id);
    if (device) device.canLock = canLock;
  }

  async setCameraAccess(id: number, access: CameraAccess): Promise<void> {
    const device = this.devices.get(id);
    if (device) device.cameraAccess = access;
  }

  async setPinPhotos(id: number, photos: boolean, onlyFirst: boolean): Promise<{ before: boolean | null } | null> {
    const device = this.devices.get(id);
    if (!device || device.pinPhotos === photos || (onlyFirst && device.pinPhotos !== null)) return null;
    const before = device.pinPhotos;
    device.pinPhotos = photos;
    return { before };
  }

  async setLocked(id: number, locked: boolean, sessionChangeId?: string): Promise<void> {
    if (sessionChangeId !== undefined) {
      const locks = this.sessionChanges.get(sessionChangeId);
      if (!locks) throw new SessionChangeOverError();
      locks.set(id, locked);
      return;
    }
    const device = this.devices.get(id);
    if (device) device.locked = locked;
  }

  /** A session start or stop ends: `committed` when it took place. */
  endSessionChange(id: string, committed: boolean): void {
    const locks = this.sessionChanges.get(id);
    this.sessionChanges.delete(id);
    if (!committed) return;
    for (const [deviceId, locked] of locks ?? []) {
      const device = this.devices.get(deviceId);
      if (device) device.locked = locked;
    }
  }

  private asItIs(device: CompanionDeviceRecord): CompanionDeviceRecord {
    const asked = [...this.sessionChanges.values()].map((locks) => locks.get(device.id));
    return { ...device, locked: asked.filter((locked) => locked !== undefined).at(-1) ?? device.locked };
  }

  async updateDevice(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord | null> {
    const device = this.devices.get(id);
    if (!device) return null;
    if ([...this.devices.values()].some((other) => other.id !== id && other.name === changes.name))
      throw new CompanionNameTakenError();
    Object.assign(device, changes);
    return { ...device };
  }

  async deleteDevice(id: number): Promise<void> {
    this.devices.delete(id);
  }

  async findResourcesControlledBy(deviceId: number): Promise<CompanionControlledResource[]> {
    return this.controlledResources.get(deviceId) ?? [];
  }
}
