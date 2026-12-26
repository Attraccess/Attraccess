// What a device or group can do. Built once per list Zigbee2MQTT sends, not per value.
import { MAIN_DEVICE_PART, type DeviceText } from '@attraccess/plugins-backend-sdk';
import type { Located } from '../bridge/bridges.service';
import { entryOf } from '../bridge/inventory';
import type { Inventory } from '../bridge/model';
import { assemble, mapExposes } from '../mapping/map-exposes';
import type { ActionBinding, DeviceModel, StateBinding } from '../mapping/model';
import { text } from '../mapping/names';
import type { Z2mDevice, Z2mGroup } from '../z2m/messages';

const RAW_ACTION = 'send_message';
const MAX_ABILITIES = 6;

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
    timeoutSeconds: 20,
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

interface Mapped {
  model: DeviceModel;
  usable: boolean;
}

const mapped = new WeakMap<Z2mDevice, Mapped>();

function map(device: Z2mDevice): Mapped {
  try {
    const model = mapExposes(device.definition?.exposes ?? []);
    const usable = device.supported && device.definition !== null;
    return { model: usable ? assemble({ ...model, actions: [...model.actions, rawAction] }) : model, usable };
  } catch {
    // What a device exposes comes from outside: one that nobody can read must not take the others with it.
    return { model: assemble({ states: [], actions: [], events: [] }), usable: false };
  }
}

function mappedOf(device: Z2mDevice): Mapped {
  const known = mapped.get(device) ?? map(device);
  mapped.set(device, known);
  return known;
}

/** Zigbee2MQTT supports the model, and what it exposes could be read. */
export const isUsable = (device: Z2mDevice): boolean => mappedOf(device).usable;

const groupModels = new WeakMap<Inventory, Map<Z2mGroup, DeviceModel>>();

function groupModelOf(inventory: Inventory, group: Z2mGroup): DeviceModel {
  const models = groupModels.get(inventory) ?? new Map<Z2mGroup, DeviceModel>();
  groupModels.set(inventory, models);
  const model = models.get(group) ?? groupModel(inventory, group);
  models.set(group, model);
  return model;
}

/**
 * A group offers what all its members can do, and shows what Zigbee2MQTT reports for it. A member that is one channel
 * of a device counts with that channel.
 */
function groupModel(inventory: Inventory, group: Z2mGroup): DeviceModel {
  const members = group.members.flatMap((member) => {
    const device = entryOf(inventory, member.ieee)?.device;
    if (!device) return [];
    const { model } = mappedOf(device);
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
  const suffix = `_${first.channel}`;
  const plain = (property: string) =>
    first.channel !== MAIN_DEVICE_PART && property.endsWith(suffix) ? property.slice(0, -suffix.length) : property;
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
      sets: entry.sets?.map((write) => ({ ...write, property: plain(write.property) })),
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

export function modelOf({ connection, device, group }: Located): DeviceModel {
  if (device) return mappedOf(device).model;
  // A located group is always one of the inventory it was found in.
  return groupModelOf(connection.inventory as Inventory, group as Z2mGroup);
}

/**
 * A few names a person recognizes a device by: what it can be told, then what happens at it, then what it measures. Its
 * settings come last, and what is about its own condition is left out.
 */
export function abilitiesOf(device: Z2mDevice): DeviceText[] {
  const { actions, events, states } = mappedOf(device).model;
  const told = actions.filter(({ action }) => action.key !== RAW_ACTION);
  const measured = states.filter(({ state }) => state.key !== 'linkquality');
  const all = [
    ...told.filter(({ category }) => !category).map(({ action }) => action.name),
    ...events.map(({ event }) => event.name),
    ...measured.filter(({ category }) => !category).map(({ state }) => state.name),
    ...told.filter(({ category }) => category === 'config').map(({ action }) => action.name),
    ...measured.filter(({ category }) => category === 'config').map(({ state }) => state.name),
  ];
  return [...new Map(all.map((name) => [name.en, name])).values()].slice(0, MAX_ABILITIES);
}
