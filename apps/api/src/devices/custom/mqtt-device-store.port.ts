import type { MqttDeviceDefinition, MqttDeviceRecord } from '@attraccess/application-models';
import type { DeviceStore } from './device-store.port';

export interface MqttDeviceStore extends DeviceStore<MqttDeviceDefinition, MqttDeviceRecord> {
  /** The MQTT devices on one MQTT server, by name. */
  findOnServer(serverId: number): Promise<Pick<MqttDeviceRecord, 'id' | 'name'>[]>;
}

export const MQTT_DEVICE_STORE = Symbol.for('attraccess.devices.mqtt-device-store');
