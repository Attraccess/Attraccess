import { MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceObservation,
  type DeviceObserver,
  type DevicePictureRequest,
  type DeviceProvider,
  type DeviceReading,
} from '@attraccess/plugins-backend-sdk';
import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { GONE } from '../errors';
import { bundledLogo } from '../pictures/logos';
import { zigbee2mqttPicture } from '../pictures/zigbee2mqtt-picture';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { MqttDeviceActionsService } from './actions/mqtt-device-actions.service';
import { CustomDeviceRegistration } from './custom-device-registration';
import { mqttDescriptionOf } from './model/mqtt-description';
import type { MqttDeviceRecord } from './mqtt-device-store.port';
import { MqttDeviceService } from './mqtt-device.service';
import { MqttTopicsService } from './mqtt/mqtt-topics.service';
import { CustomDeviceObservation } from './observation/custom-device-observation';
import { MqttSource } from './observation/mqtt-source';

/** The MQTT devices under the key `mqtt`. */
@Injectable()
export class MqttDeviceProvider implements DeviceProvider, OnModuleInit, OnModuleDestroy {
  /** What the Devices page shows as the name of the provider. */
  readonly name = 'MQTT device';
  /** Shorter in tests. */
  minuteMs: number | undefined;
  private readonly registration: CustomDeviceRegistration<MqttDeviceRecord>;

  constructor(
    registry: DeviceProviderRegistry,
    private readonly mqttDevices: MqttDeviceService,
    private readonly actions: MqttDeviceActionsService,
    private readonly topics: MqttTopicsService,
  ) {
    this.registration = new CustomDeviceRegistration<MqttDeviceRecord>({
      key: MQTT_DEVICE_PROVIDER,
      provider: this,
      registry,
      devices: mqttDevices,
      describe: mqttDescriptionOf,
      observationOf: (deviceId, observer) => this.observationOf(deviceId, observer),
    });
  }

  onModuleInit(): void {
    this.registration.start();
  }

  onModuleDestroy(): void {
    this.registration.stop();
  }

  list(): Promise<readonly DeviceDescription[]> {
    return this.registration.list();
  }

  describe(deviceId: string): Promise<DeviceDescription | null> {
    return this.registration.describe(deviceId);
  }

  observe(deviceId: string, observer: DeviceObserver): DeviceObservation {
    return this.registration.observe(deviceId, observer);
  }

  /** The logos Attraccess ships, and Zigbee2MQTT's picture of a model. */
  async picture({ kind, key, signal }: DevicePictureRequest): Promise<Uint8Array | null> {
    return kind === 'logo' ? bundledLogo(key) : zigbee2mqttPicture(key, signal);
  }

  /** An MQTT device is told its values by the server, so there is nothing to ask for. */
  async read(): Promise<DeviceReading> {
    return unavailableReading('not_reported');
  }

  async execute(request: DeviceActionRequest): Promise<DeviceActionResult> {
    const definition = (await this.mqttDevices.record(request.deviceId))?.definition;
    if (!definition) return { outcome: 'refused', reason: GONE.device };
    if (request.part !== MAIN_DEVICE_PART) return { outcome: 'refused', reason: GONE.part };
    const action = definition.actions.find(({ key }) => key === request.action);
    if (!action) return { outcome: 'refused', reason: GONE.action };
    return this.actions.run({ definition, action, given: request.arguments });
  }

  private observationOf(deviceId: string, observer: DeviceObserver): CustomDeviceObservation<MqttDeviceRecord> {
    return new CustomDeviceObservation<MqttDeviceRecord>(deviceId, observer, {
      find: (id) => this.mqttDevices.record(id),
      hear: ({ definition }, listener) => new MqttSource(definition, this.topics, listener, this.minuteMs),
      describe: mqttDescriptionOf,
    });
  }
}
