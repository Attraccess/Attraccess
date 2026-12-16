// A stored definition as the flow nodes and the Devices page see it: one device with one part.
import type {
  CustomDeviceActionDefinition,
  CustomDeviceArgument,
  CustomDeviceEventDefinition,
  CustomDeviceRecord,
  CustomDeviceStateDefinition,
} from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceArgument,
  type DeviceDescription,
  type DeviceEvent,
  type DeviceHealth,
  type DeviceState,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';

export const UNKNOWN: DeviceHealth = { state: 'unknown', reason: null, since: null };

/** The provider answers by itself within the timeout of an action; the limit outside is only the last resort. */
const LAST_RESORT_SECONDS = 5;

/** Administrators give names in one language. */
const same = (text: string): DeviceText => ({ en: text, de: text });

const optionsOf = (options: readonly { value?: string; name: string }[]) =>
  options.map(({ value = '', name }) => ({ value, name: same(name) }));

const stateOf = ({ key, name, type, unit, options, cumulative, source }: CustomDeviceStateDefinition): DeviceState => ({
  key,
  name: same(name),
  type,
  unit,
  cumulative,
  readable: source.kind === 'http',
  ...(type === 'enum' ? { options: optionsOf(options) } : {}),
});

const eventOf = ({ key, name }: CustomDeviceEventDefinition): DeviceEvent => ({ key, name: same(name) });

function argumentOf(argument: CustomDeviceArgument): DeviceArgument {
  // What was left empty in the form is not said at all.
  const given = Object.fromEntries(Object.entries(argument).filter(([, value]) => value !== null));
  return {
    ...given,
    name: same(argument.name),
    ...(argument.type === 'choice' ? { options: optionsOf(argument.options) } : {}),
  } as DeviceArgument;
}

/** HTTP answers and MQTT replies confirm; a broker that took a message says nothing about the device. */
const confirms = ({ request, waitForAnswer }: CustomDeviceActionDefinition): boolean =>
  request.kind === 'http' ? waitForAnswer : request.reply !== null;

const LOCK_GUARD: DeviceText = {
  en: 'This really operates a lock. Make sure that is safe right now.',
  de: 'Das betätigt wirklich ein Schloss. Stell sicher, dass das jetzt unbedenklich ist.',
};

const actionOf = (action: CustomDeviceActionDefinition, type: DeviceDescription['type']): DeviceAction => {
  const { key, name, request, timeoutSeconds } = action;
  // One exchange at a time per reply topic: nobody can say beforehand how long the ones before take.
  const queued = request.kind === 'mqtt' && request.reply !== null;
  return {
    key,
    name: same(name),
    arguments: action.arguments.map(argumentOf),
    timeoutSeconds: queued || timeoutSeconds === null ? null : timeoutSeconds + LAST_RESORT_SECONDS,
    confirms: confirms(action),
    // Which action opens it is the administrator's secret: every action of a lock is guarded.
    ...(type === 'lock' ? { guard: { text: LOCK_GUARD } } : {}),
  };
};

export const descriptionOf = (
  { id, name, definition }: Pick<CustomDeviceRecord, 'id' | 'name' | 'definition'>,
  health: DeviceHealth = UNKNOWN,
): DeviceDescription => ({
  id,
  name,
  type: definition.type,
  model: definition.model,
  health,
  removable: true,
  renamable: true,
  parts: [
    {
      key: MAIN_DEVICE_PART,
      name: same(name),
      states: definition.states.map(stateOf),
      events: definition.events.map(eventOf),
      actions: definition.actions.map((action) => actionOf(action, definition.type)),
    },
  ],
});
