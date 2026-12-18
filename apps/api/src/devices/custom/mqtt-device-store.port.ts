import type { MqttDeviceDefinition } from '@attraccess/application-models';
import type { DeviceStore, StoredDevice } from './device-store.port';

/** A stored MQTT device. */
export type MqttDeviceRecord = StoredDevice<MqttDeviceDefinition>;

export interface MqttDeviceStore extends DeviceStore<MqttDeviceDefinition> {
  /** The MQTT devices on one MQTT server, by name. */
  findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]>;
}

export const MQTT_DEVICE_STORE = Symbol.for('attraccess.devices.mqtt-device-store');
