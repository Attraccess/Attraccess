import type { CustomDeviceDefinition, CustomDeviceKind, CustomDeviceRecord } from '@attraccess/application-models';

export interface CustomDeviceInput {
  kind: CustomDeviceKind;
  name: string;
  /** Its secret values are encrypted. */
  definition: CustomDeviceDefinition;
}

export interface CustomDeviceStore {
  /** Every HTTP and MQTT device, or only those of one kind, by name. */
  list(kind?: CustomDeviceKind): Promise<CustomDeviceRecord[]>;
  /** Null also for an ID that is no UUID: a flow may name anything. */
  find(id: string): Promise<CustomDeviceRecord | null>;
  create(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord>;
  /** Null when the device is gone. */
  update(id: string, input: CustomDeviceInput): Promise<CustomDeviceRecord | null>;
  /** Whether there was one to delete. */
  delete(id: string): Promise<boolean>;
}

export const CUSTOM_DEVICE_STORE = Symbol.for('attraccess.devices.custom-device-store');
