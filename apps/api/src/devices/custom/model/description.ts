// A stored definition as the flow nodes and the Devices page see it: one device with one part. What both kinds describe
// the same way is here; `http-description.ts` and `mqtt-description.ts` say the rest.
import type { CustomDeviceArgument, CustomDeviceSetState } from '@attraccess/application-models';
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceArgument,
  type DeviceDescription,
  type DeviceEvent,
  type DeviceHealth,
  type DeviceState,
  type DeviceStateEffect,
  type DeviceText,
} from '@attraccess/plugins-backend-sdk';

export const UNKNOWN: DeviceHealth = { state: 'unknown', reason: null, since: null };

/** The provider answers by itself within the timeout of an action; the limit outside is only the last resort. */
const LAST_RESORT_SECONDS = 5;

/** Administrators give names in one language. */
const same = (text: string): DeviceText => ({ en: text, de: text });

const optionsOf = (options: readonly { value?: string; name: string }[]) =>
  options.map(({ value = '', name }) => ({ value, name: same(name) }));

export const stateOf = (
  { key, name, type, unit, options, cumulative }: DescribedState,
  /** Whether the device can be asked for it now. */
  readable: boolean,
): DeviceState => ({
  key,
  name: same(name),
  type,
  unit,
  cumulative,
  readable,
  ...(type === 'enum' ? { options: optionsOf(options) } : {}),
});

export const eventOf = ({ key, name }: { key: string; name: string }): DeviceEvent => ({ key, name: same(name) });

function argumentOf(argument: CustomDeviceArgument): DeviceArgument {
  // What was left empty in the form is not said at all.
  const given = Object.fromEntries(Object.entries(argument).filter(([, value]) => value !== null));
  return {
    ...given,
    name: same(argument.name),
    ...(argument.type === 'choice' ? { options: optionsOf(argument.options) } : {}),
  } as DeviceArgument;
}

interface DescribedState {
  key: string;
  name: string;
  type: DeviceState['type'];
  unit: string | null;
  options: readonly { value?: string; name: string }[];
  cumulative: boolean;
}

interface DescribedAction {
  key: string;
  name: string;
  arguments: readonly CustomDeviceArgument[];
  timeoutSeconds: number | null;
  /** Missing in a definition that was saved before it existed. */
  sets?: readonly CustomDeviceSetState[];
}

interface DescribedDefinition {
  states: readonly { key: string; type: string }[];
  actions: readonly { key: string }[];
}

/**
 * The states an action sets. A device with the actions `on` and `off` is a switch: without anything said about them,
 * they set its state `on`, whether it reports one or not.
 */
function setsOf({ key, sets = [] }: DescribedAction, { states, actions }: DescribedDefinition): DeviceStateEffect[] {
  if (sets.length > 0) {
    return sets.map(({ state, value, argument }): DeviceStateEffect =>
      argument === null ? { state, value } : { state, argument },
    );
  }
  const isPair = ['on', 'off'].every((one) => actions.some((action) => action.key === one));
  if (!isPair || (key !== 'on' && key !== 'off')) return [];
  // Another kind of state that happens to have this key is not compared with it.
  const isOther = states.some((state) => state.key === 'on' && state.type !== 'boolean');
  return [{ state: isOther ? 'on-off' : 'on', value: key === 'on' }];
}

export const actionOf = (
  action: DescribedAction,
  definition: DescribedDefinition,
  {
    confirms,
    queued,
  }: {
    /** HTTP answers and MQTT replies confirm; a broker that took a message says nothing about the device. */
    confirms: boolean;
    /** One exchange at a time per reply topic: nobody can say beforehand how long the ones before take. */
    queued: boolean;
  },
): DeviceAction => ({
  key: action.key,
  name: same(action.name),
  arguments: action.arguments.map(argumentOf),
  timeoutSeconds: queued || action.timeoutSeconds === null ? null : action.timeoutSeconds + LAST_RESORT_SECONDS,
  confirms,
  ...optional('sets', setsOf(action, definition)),
});

const optional = <K extends string, T>(key: K, list: readonly T[]) =>
  (list.length > 0 ? { [key]: list } : {}) as Partial<Record<K, readonly T[]>>;

export const deviceOf = (
  { id, name }: { id: string; name: string },
  part: { states: DeviceState[]; events: DeviceEvent[]; actions: DeviceAction[] },
  health: DeviceHealth,
): DeviceDescription => ({
  id,
  name,
  health,
  removable: true,
  renamable: true,
  parts: [{ key: MAIN_DEVICE_PART, name: same(name), ...part }],
});
