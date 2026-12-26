import type {
  CompanionControlledResource,
  CompanionDeviceChanges,
  CompanionDeviceRecord,
} from '@attraccess/application-models';

/** Another PC already has the name. */
export class CompanionNameTakenError extends Error {}

export interface CompanionDeviceStore {
  /** Registers a new device with its token hash and display name. */
  registerDevice(input: { name: string; tokenHash: string }): Promise<CompanionDeviceRecord>;
  findDevice(id: number): Promise<CompanionDeviceRecord | null>;
  listDevices(): Promise<CompanionDeviceRecord[]>;
  /** Stamps the last connection time and, when reported, the app version. */
  recordConnection(id: number, appVersion?: string): Promise<void>;
  /** Persists the lock state so a restarted or offline device re-locks on its next authentication. */
  setLocked(id: number, locked: boolean): Promise<void>;
  /** Changes only the given fields; null when the PC is gone. Throws `CompanionNameTakenError` when another PC has the name. */
  updateDevice(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord | null>;
  deleteDevice(id: number): Promise<void>;
  /** Distinct resources whose flows control the PC (*Control device* nodes), switched-off flows included. */
  findResourcesControlledBy(deviceId: number): Promise<CompanionControlledResource[]>;
}

export const COMPANION_DEVICE_STORE = Symbol.for('attraccess.companion.device-store');
