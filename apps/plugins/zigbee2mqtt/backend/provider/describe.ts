// A Zigbee2MQTT device or group as the device nodes, the Devices page and the resource page see it.
import {
  deviceReading,
  unavailableReading,
  type DeviceAttention,
  type DeviceDescription,
  type DeviceHealth,
  type DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import type { Located } from '../bridge/bridges.service';
import type { BridgeConnection } from '../bridge/connection';
import { groupDeviceId } from '../bridge/inventory';
import type { StateBinding } from '../mapping/model';
import { text } from '../mapping/names';
import type { Reason } from '../reasons';
import { isUsable, modelOf } from './models';

const FIRMWARE_FEATURE = 'firmware';
const LOW_BATTERY_PERCENT = 15;

export const nameOfLocated = (located: Located): string => (located.device ?? located.group).name;

/** Why a connection that is not online cannot be used. */
export const linkReason = ({ status }: BridgeConnection): Reason =>
  status === 'server_unreachable' ? 'broker_unreachable' : 'bridge_offline';

const sleeps = ({ device }: Located): boolean => device?.powerSource === 'Battery';

export function healthOf(located: Located): DeviceHealth {
  const { connection, device } = located;
  const health = (state: DeviceHealth['state'], reason: Reason | null = null) => ({ state, reason, since: null });
  if (device?.disabled) return health('unknown', 'disabled_in_zigbee2mqtt');
  // As with MQTT devices: whoever watches a device has to learn that nothing can be heard from it any more.
  if (connection.status === 'server_unreachable') return health('unreachable', 'broker_unreachable');
  if (connection.status !== 'online') return health('unknown', linkReason(connection));
  if (device?.interview === 'failed') return health('faulted', 'interview_failed');
  if (connection.availability.get(nameOfLocated(located)) === false) {
    // A battery device without news sleeps; only mains powered ones are expected to answer.
    return sleeps(located) ? health('sleeping') : health('unreachable', 'device_offline');
  }
  return health('reachable');
}

/** Why a value cannot be shown, or the value as it was last reported. */
export function readingOf(binding: StateBinding, connection: BridgeConnection, name: string) {
  const unit = binding.state.unit ?? null;
  const unavailable = (reason: Reason) => unavailableReading(reason, null, { unit });
  // What is cached is from before the JSON was switched off.
  if (connection.inventory?.info?.jsonDisabled) return unavailable('json_disabled');
  const raw = connection.states.get(name)?.[binding.property];
  const at = connection.reported.get(name)?.get(binding.property);
  const value = raw === undefined || raw === null ? null : binding.decode(raw);
  return value === null
    ? unavailable('not_reported')
    : deviceReading(value, { unit, observedAt: at ? new Date(at).toISOString() : null });
}

/** The value as it counts now: of a device that does not answer, only the last known one is left. */
export function currentReading(binding: StateBinding, located: Located) {
  const reading = readingOf(binding, located.connection, nameOfLocated(located));
  if (!reading.available || healthOf(located).state !== 'unreachable') return reading;
  return unavailableReading('device_unreachable' satisfies Reason, reading);
}

export function readingsOf(located: Located): DeviceStateReading[] {
  return modelOf(located).states.map((binding) => ({
    part: binding.part,
    state: binding.state.key,
    reading: currentReading(binding, located),
  }));
}

const attention = (key: string, severity: DeviceAttention['severity'], en: string, de: string): DeviceAttention => ({
  key,
  severity,
  text: text(en, de),
});

function attentionOf(located: Located): DeviceAttention[] {
  const { connection, device } = located;
  const found: DeviceAttention[] = [];
  const values = connection.states.get(nameOfLocated(located));
  const battery = values?.['battery'];
  if (values?.['battery_low'] === true || (typeof battery === 'number' && battery < LOW_BATTERY_PERCENT)) {
    found.push(attention('battery_low', 'warning', 'The battery is low.', 'Die Batterie ist schwach.'));
  }
  if (connection.inventory?.info?.jsonDisabled) {
    found.push(
      attention(
        'json_disabled',
        'danger',
        'Zigbee2MQTT publishes no JSON, so no values can be read. Set "advanced.output" to "json" there.',
        'Zigbee2MQTT veröffentlicht kein JSON, daher können keine Werte gelesen werden. Setzen Sie dort "advanced.output" auf "json".',
      ),
    );
  }
  if (!device) return found;
  if (device.interview === 'failed') {
    found.push(
      attention(
        'interview_failed',
        'danger',
        'Zigbee2MQTT could not read what this device can do. Set it up again in its settings.',
        'Zigbee2MQTT konnte nicht lesen, was dieses Gerät kann. Richten Sie es in seinen Einstellungen neu ein.',
      ),
    );
  }
  if (device.disabled) {
    found.push(
      attention(
        'disabled',
        'warning',
        'This device is disabled in Zigbee2MQTT and does nothing until it is enabled there.',
        'Dieses Gerät ist in Zigbee2MQTT deaktiviert und tut nichts, bis es dort aktiviert wird.',
      ),
    );
  }
  if (!isUsable(device)) {
    found.push(
      attention(
        'unsupported',
        'info',
        'Zigbee2MQTT does not support this model, so it offers nothing to read or switch.',
        'Zigbee2MQTT unterstützt dieses Modell nicht, daher gibt es nichts zu lesen oder zu schalten.',
      ),
    );
  }
  return found;
}

interface DescribeOptions {
  /** Product pictures may be loaded from zigbee2mqtt.io. */
  pictures: boolean;
}

export function deviceIdOf(located: Located): string | null {
  if (located.device) return located.device.ieee;
  return located.connection.inventory && groupDeviceId(located.connection.inventory, located.group);
}

export function describeLocated(located: Located, { pictures }: DescribeOptions): DeviceDescription {
  const model = located.device?.definition?.model;
  return {
    id: deviceIdOf(located) as string,
    name: nameOfLocated(located),
    mqttAddress: {
      serverId: located.connection.config.mqttServerId,
      topic: `${located.connection.config.baseTopic}/${nameOfLocated(located)}`,
    },
    parts: modelOf(located).parts,
    health: healthOf(located),
    ...(sleeps(located) ? { sleeps: true } : {}),
    // Groups are created, renamed and deleted in Zigbee2MQTT.
    removable: Boolean(located.device),
    renamable: Boolean(located.device),
    attention: attentionOf(located),
    features: [
      ...(located.device ? ['zigbee'] : ['group']),
      ...(located.device?.definition?.supportsOta ? [FIRMWARE_FEATURE] : []),
    ],
    picture: { ...(pictures && model ? { product: model } : {}), logo: 'zigbee2mqtt' },
  };
}
