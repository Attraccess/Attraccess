// The MQTT devices that are probably the same as a device a plugin offers over MQTT, such as one of Zigbee2MQTT.
import { isCustomDeviceProvider, MQTT_DEVICE_PROVIDER } from '@attraccess/application-models';
import { Inject, Injectable } from '@nestjs/common';
import type { AuditActor } from '../../../audit/recorder/audit-event';
import { MqttDeviceService } from '../../../devices/custom/mqtt-device.service';
import { DEVICE_FLOW_LOOKUP, type DeviceFlowLookup } from '../../../devices/directory/device-flow-lookup.port';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import { deviceKeyOf } from '../../../devices/directory/node-use';
import type { DeviceRef } from '../../../devices/model/node-config';
import type { MqttReplacementDto } from './device-replacement.dto';
import { deviceFinder } from './mqtt-address';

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
    const deviceAt = deviceFinder(offered);
    const flowsOf = new Map<unknown, Set<number>>();
    for (const { data, flow } of nodes)
      flowsOf.set(data?.deviceId, (flowsOf.get(data?.deviceId) ?? new Set()).add(flow.id));
    return records.flatMap(({ id, name, definition }) => {
      const found = deviceAt(definition);
      if (!found) return [];
      const { target } = found.device;
      return [
        {
          id,
          name,
          target,
          topic: found.topic,
          flows: flowsOf.get(id)?.size ?? 0,
          keptBoth: kept.get(id) === deviceKeyOf(target),
        },
      ];
    });
  }

  /** Both devices stay: this one is not offered to be replaced by that one any more. */
  async keepBoth(id: string, other: DeviceRef, actor: AuditActor): Promise<void> {
    await this.mqttDevices.setKeptBeside(id, deviceKeyOf(other), actor);
  }
}
