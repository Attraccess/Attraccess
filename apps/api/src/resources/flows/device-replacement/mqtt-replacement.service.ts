// The MQTT devices that are probably the same as a device a plugin offers over MQTT, such as one of Zigbee2MQTT.
import { isCustomDeviceProvider, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import { MqttDeviceService } from '../../../devices/custom/mqtt-device.service';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from '../../../devices/directory/device-flow-lookup.port';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import { deviceKeyOf } from '../../../devices/directory/node-use';
import type { DeviceRef } from '../../../devices/model/node-config';
import type { MqttReplacementDto } from './device-replacement.dto';
import { deviceAt } from './mqtt-address';

@Injectable()
export class MqttReplacementService {
  constructor(
    private readonly lookup: DeviceLookupService,
    private readonly mqttDevices: MqttDeviceService,
    @Inject(DEVICE_FLOW_LOOKUP) private readonly deviceFlows: DeviceFlowLookup,
  ) {}

  /** Every MQTT device whose topics are those of exactly one other device. Guesses: a person decides. */
  async list(): Promise<MqttReplacementDto[]> {
    const providers = this.lookup.registered().filter((key) => !isCustomDeviceProvider(key));
    const lists = await Promise.all(providers.map((key) => this.lookup.listRecent(key)));
    const offered = lists.flatMap(({ provider, devices }) =>
      (devices ?? []).flatMap(({ id, name, mqttAddress }) =>
        mqttAddress
          ? [
              {
                address: mqttAddress,
                target: { provider: provider.key, deviceId: id, name, providerName: provider.name },
              },
            ]
          : [],
      ),
    );
    if (offered.length === 0) return [];
    const [records, kept, nodes] = await Promise.all([
      this.mqttDevices.records(),
      this.mqttDevices.keptBeside(),
      this.deviceFlows.findDeviceNodes({ provider: MQTT_DEVICE_PROVIDER }),
    ]);
    return records.flatMap(({ id, name, definition }) => {
      const found = deviceAt(definition, offered);
      if (!found) return [];
      const { target } = found.device;
      const flows = new Set(nodes.filter(({ data }) => data?.deviceId === id).map(({ flow }) => flow.id));
      return [
        { id, name, target, topic: found.topic, flows: flows.size, keptBoth: kept.get(id) === deviceKeyOf(target) },
      ];
    });
  }

  /** Both devices stay: this one is not offered to be replaced by that one any more. */
  async keepBoth(id: string, other: DeviceRef): Promise<void> {
    await this.mqttDevices.get(id);
    await this.mqttDevices.setKeptBeside(id, deviceKeyOf(other));
  }
}
