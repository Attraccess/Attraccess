import type { HttpDeviceDefinition, HttpDeviceRecord } from '@attraccess/application-models';
import type { DeviceStore } from './device-store.port';

export type HttpDeviceStore = DeviceStore<HttpDeviceDefinition, HttpDeviceRecord>;

export const HTTP_DEVICE_STORE = Symbol.for('attraccess.devices.http-device-store');
