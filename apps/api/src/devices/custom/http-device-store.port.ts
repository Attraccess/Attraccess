import type { HttpDeviceDefinition } from '@attraccess/application-models';
import type { DeviceStore, StoredDevice } from './device-store.port';

/** A stored HTTP device. Secret values in the definition are encrypted. */
export type HttpDeviceRecord = StoredDevice<HttpDeviceDefinition>;

export type HttpDeviceStore = DeviceStore<HttpDeviceDefinition>;

export const HTTP_DEVICE_STORE = Symbol.for('attraccess.devices.http-device-store');
