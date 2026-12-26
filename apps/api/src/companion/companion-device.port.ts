import type {
  CompanionControlledResource,
  CompanionDeviceChanges,
  CompanionDeviceRecord,
} from '@attraccess/application-models';

/** Another PC already has the name. */
export class CompanionNameTakenError extends Error {}

/** The session start or stop a lock belongs to was cut off; nobody may act for it any more. */
export class SessionChangeOverError extends Error {
  constructor() {
    super('The session change was interrupted');
  }
}

/** What a device says about itself when it signs in; what is missing stays as it was. */
export type CompanionSelfReport = { platform?: string; canLock?: boolean };

export interface CompanionDeviceStore {
  /** Registers a new device with its token hash and display name. */
  registerDevice(input: { name: string; tokenHash: string; platform?: string }): Promise<CompanionDeviceRecord>;
  findDevice(id: number): Promise<CompanionDeviceRecord | null>;
  listDevices(): Promise<CompanionDeviceRecord[]>;
  /** Stamps the last connection time and stores what the device reported about itself. */
  recordConnection(id: number, appVersion?: string, about?: CompanionSelfReport): Promise<void>;
  setCanLock(id: number, canLock: boolean): Promise<void>;
  /**
   * Persists the lock state so a restarted or offline device re-locks on its next authentication. With `sessionChangeId`
   * (iPads only) it counts while that session start or stop runs and afterwards only if the change took place; throws
   * `SessionChangeOverError` when the change is over already.
   */
  setLocked(id: number, locked: boolean, sessionChangeId?: string): Promise<void>;
  /** Changes only the given fields; null when the PC is gone. Throws `CompanionNameTakenError` when another PC has the name. */
  updateDevice(id: number, changes: CompanionDeviceChanges): Promise<CompanionDeviceRecord | null>;
  deleteDevice(id: number): Promise<void>;
  /** Distinct resources whose flows control the PC (*Control device* nodes), switched-off flows included. */
  findResourcesControlledBy(deviceId: number): Promise<CompanionControlledResource[]>;
}

export const COMPANION_DEVICE_STORE = Symbol.for('attraccess.companion.device-store');
