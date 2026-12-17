// The two providers of the devices administrators define: one for HTTP devices, one for MQTT devices. Both are the
// same class with the kind they offer; Nest makes them from these definitions.
import { CUSTOM_DEVICE_PROVIDERS, type CustomDeviceKind } from '@attraccess/application-models';
import type { FactoryProvider } from '@nestjs/common';
import { EncryptionService } from '../../encryption/encryption.service';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { CustomDeviceActionsService } from './actions/custom-device-actions.service';
import { CustomDeviceProvider } from './custom-device.provider';
import { CustomDeviceService } from './custom-device.service';
import { HttpPollsService } from './http/http-polls.service';
import { MqttTopicsService } from './mqtt/mqtt-topics.service';

/** What the Devices page shows as the name of the provider. */
export const CUSTOM_DEVICE_PROVIDER_NAMES: Readonly<Record<CustomDeviceKind, string>> = {
  http: 'HTTP device',
  mqtt: 'MQTT device',
};

export const HTTP_DEVICE_PROVIDER_TOKEN = Symbol.for('attraccess.devices.http-provider');
export const MQTT_DEVICE_PROVIDER_TOKEN = Symbol.for('attraccess.devices.mqtt-provider');

export type CustomDeviceProviderParts =
  ConstructorParameters<typeof CustomDeviceProvider> extends [unknown, unknown, unknown, ...infer Parts]
    ? Parts
    : never;

/** The provider of the devices of one kind. */
export const customDeviceProviderOf = (kind: CustomDeviceKind, ...parts: CustomDeviceProviderParts) =>
  new CustomDeviceProvider(CUSTOM_DEVICE_PROVIDER_NAMES[kind], CUSTOM_DEVICE_PROVIDERS[kind], [kind], ...parts);

const inject = [
  DeviceProviderRegistry,
  CustomDeviceService,
  CustomDeviceActionsService,
  MqttTopicsService,
  HttpPollsService,
  EncryptionService,
];

const providerFor = (provide: symbol, kind: CustomDeviceKind): FactoryProvider => ({
  provide,
  inject,
  useFactory: (...parts: CustomDeviceProviderParts) => customDeviceProviderOf(kind, ...parts),
});

export const CUSTOM_DEVICE_PROVIDER_DEFINITIONS: FactoryProvider[] = [
  providerFor(HTTP_DEVICE_PROVIDER_TOKEN, 'http'),
  providerFor(MQTT_DEVICE_PROVIDER_TOKEN, 'mqtt'),
];
