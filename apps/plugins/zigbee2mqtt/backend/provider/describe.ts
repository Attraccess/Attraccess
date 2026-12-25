// A Zigbee2MQTT device or group as the device nodes, the Devices page and the resource page see it.
import {
  deviceReading,
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceAttention,
  type DeviceDescription,
  type DeviceHealth,
  type DeviceStateReading,
} from '@attraccess/plugins-backend-sdk';
import { groupDeviceId, type Located, type LocatedGroup } from '../bridge/bridges.service';
import type { BridgeConnection } from '../bridge/connection';
import { assemble, mapExposes } from '../mapping/map-exposes';
import type { ActionBinding, DeviceModel, StateBinding } from '../mapping/model';
import { text } from '../mapping/names';
import type { Reason } from '../reasons';
import type { Z2mDevice } from '../z2m/messages';

export const RAW_ACTION = 'send_message';
export const FIRMWARE_FEATURE = 'firmware';
const LOW_BATTERY_PERCENT = 15;
const ACTION_TIMEOUT_SECONDS = 20;

/** The escape hatch: any message to the device's `set` topic. Last, so that it is never preselected. */
const rawAction: ActionBinding = {
  part: MAIN_DEVICE_PART,
  action: {
    key: RAW_ACTION,
    name: text('Send own message', 'Eigene Nachricht senden'),
    arguments: [
      {
        key: 'message',
        name: text('Message (JSON)', 'Nachricht (JSON)'),
        type: 'text',
        multiline: true,
        required: true,
      },
    ],
    timeoutSeconds: ACTION_TIMEOUT_SECONDS,
    confirms: false,
    guard: {
      text: text(
        'The message goes to the device as it is written.',
        'Die Nachricht geht so an das Gerät, wie sie geschrieben ist.',
      ),
    },
  },
  command: (args) => {
    try {
      const payload = JSON.parse(String(args['message'])) as unknown;
      if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return 'message_not_an_object';
      return { payload: payload as Record<string, unknown>, expect: [] };
    } catch {
      return 'message_not_json';
    }
  },
};

const models = new WeakMap<Z2mDevice, DeviceModel>();

function deviceModel(device: Z2mDevice): DeviceModel {
  let model = models.get(device);
  if (!model) {
    const mapped = mapExposes(device.definition?.exposes ?? []);
    const usable = device.supported && device.definition !== null;
    model = usable ? assemble({ ...mapped, actions: [...mapped.actions, rawAction] }) : mapped;
    models.set(device, model);
  }
  return model;
}

/**
 * A group offers what all its members can do, and shows what Zigbee2MQTT reports for it. A member that is one channel
 * of a device counts with that channel.
 */
function groupModel({ connection, group }: LocatedGroup): DeviceModel {
  const members = group.members.flatMap((member) => {
    const device = connection.inventory?.devices.find((candidate) => candidate.ieee === member.ieee);
    if (!device) return [];
    const model = deviceModel(device);
    const channel =
      model.parts.find((part) => part.key === device.endpointNames?.[member.endpoint])?.key ?? MAIN_DEVICE_PART;
    return [{ model, channel }];
  });
  const [first, ...others] = members;
  if (!first) return assemble({ states: [], actions: [rawAction], events: [] });
  const shared = <T extends { part: string }>(of: (model: DeviceModel) => T[], key: (entry: T) => string) =>
    of(first.model)
      .filter((entry) => entry.part === first.channel)
      .filter((entry) =>
        others.every(({ model, channel }) =>
          of(model).some((other) => other.part === channel && key(other) === key(entry)),
        ),
      );
  // The group topic names a value without the channel.
  const plain = (property: string) =>
    first.channel === MAIN_DEVICE_PART ? property : property.replace(new RegExp(`_${escape(first.channel)}$`), '');
  const states: StateBinding[] = shared(
    (model) => model.states,
    (entry) => entry.state.key,
  ).map((entry) => ({
    ...entry,
    part: MAIN_DEVICE_PART,
    property: plain(entry.property),
    state: { ...entry.state, readable: false },
  }));
  const actions: ActionBinding[] = shared(
    (model) => model.actions,
    (entry) => entry.action.key,
  )
    .filter((entry) => entry.action.key !== RAW_ACTION)
    .map((entry) => ({
      part: MAIN_DEVICE_PART,
      action: entry.action,
      command: (args) => {
        const command = entry.command(args);
        if (typeof command === 'string') return command;
        return {
          payload: Object.fromEntries(Object.entries(command.payload).map(([key, value]) => [plain(key), value])),
          expect: command.expect.map((expected) => ({ ...expected, property: plain(expected.property) })),
        };
      },
    }));
  return assemble({ states, actions: [...actions, rawAction], events: [] });
}

const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const modelOf = (located: Located): DeviceModel =>
  located.device !== undefined ? deviceModel(located.device) : groupModel(located as LocatedGroup);

export const nameOfLocated = (located: Located): string => (located.device ?? located.group).name;

/** Why a connection that is not online cannot be used. */
export const linkReason = ({ status }: BridgeConnection): Reason =>
  status === 'server_unreachable' ? 'broker_unreachable' : 'bridge_offline';

export function healthOf(located: Located): DeviceHealth {
  const { connection, device } = located;
  const health = (state: DeviceHealth['state'], reason: Reason | null = null) => ({ state, reason, since: null });
  if (connection.status !== 'online') return health('unknown', linkReason(connection));
  if (device?.disabled) return health('unknown', 'disabled_in_zigbee2mqtt');
  if (device?.interview === 'failed') return health('faulted', 'interview_failed');
  if (connection.availability.get(nameOfLocated(located)) === false) {
    // A battery device without news sleeps; only mains powered ones are expected to answer.
    return device?.powerSource === 'Battery' ? health('sleeping') : health('unreachable', 'device_offline');
  }
  return health('reachable');
}

/** Why a value cannot be shown, or the value. */
export function readingOf(binding: StateBinding, connection: BridgeConnection, name: string) {
  const unit = binding.state.unit ?? null;
  const unavailable = (reason: Reason) => unavailableReading(reason, null, { unit });
  // What is cached is from before the JSON was switched off.
  if (connection.inventory?.info?.jsonDisabled) return unavailable('json_disabled');
  const raw = connection.states.get(name)?.[binding.property];
  const value = raw === undefined || raw === null ? null : binding.decode(raw);
  return value === null
    ? unavailable('not_reported')
    : deviceReading(value, { unit, observedAt: new Date().toISOString() });
}

export function readingsOf(located: Located): DeviceStateReading[] {
  const name = nameOfLocated(located);
  return modelOf(located).states.map((binding) => ({
    part: binding.part,
    state: binding.state.key,
    reading: readingOf(binding, located.connection, name),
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
  if (!device.supported || !device.definition) {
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

export interface DescribeOptions {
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
    parts: modelOf(located).parts,
    health: healthOf(located),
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
