import { MQTT_DEVICE_PROVIDER, type MqttDeviceRecord } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceActionRequest,
  type DeviceActionResult,
  type DeviceDescription,
  type DeviceHealth,
  type DeviceObserver,
  type DeviceReading,
} from '@attraccess/plugins-backend-sdk';
import { Injectable } from '@nestjs/common';
import { GONE } from '../errors';
import { DeviceProviderRegistry } from '../provider-registry.service';
import { MqttDeviceActionsService } from './actions/mqtt-device-actions.service';
import { CustomDeviceProvider } from './custom-device.provider';
import { mqttDescriptionOf } from './model/mqtt-description';
import { MqttDeviceService } from './mqtt-device.service';
import { MqttTopicsService } from './mqtt/mqtt-topics.service';
import { CustomDeviceObservation } from './observation/custom-device-observation';
import { MqttSource } from './observation/mqtt-source';

/** The MQTT devices under the key `mqtt`. */
// inheritance: HTTP and MQTT devices share one lifecycle (provider contract); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class MqttDeviceProvider extends CustomDeviceProvider<MqttDeviceRecord> {
  /** Shorter in tests. */
  minuteMs: number | undefined;

  constructor(
    registry: DeviceProviderRegistry,
    private readonly mqttDevices: MqttDeviceService,
    private readonly actions: MqttDeviceActionsService,
    private readonly topics: MqttTopicsService,
  ) {
    super('MQTT device', MQTT_DEVICE_PROVIDER, registry, mqttDevices);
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

  protected describeRecord(record: MqttDeviceRecord, health: DeviceHealth): DeviceDescription {
    return mqttDescriptionOf(record, health);
  }

  protected observationOf(deviceId: string, observer: DeviceObserver): CustomDeviceObservation<MqttDeviceRecord> {
    return new CustomDeviceObservation<MqttDeviceRecord>(deviceId, observer, {
      find: (id) => this.mqttDevices.record(id),
      hear: ({ definition }, listener) => new MqttSource(definition, this.topics, listener, this.minuteMs),
      describe: mqttDescriptionOf,
    });
  }
}
