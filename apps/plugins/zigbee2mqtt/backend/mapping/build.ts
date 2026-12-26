// What the mapping of each kind of expose is built with.
import type { DeviceAction, DeviceState, DeviceText } from '@attraccess/plugins-backend-sdk';
import { isDeepStrictEqual } from 'node:util';
import type { Json } from '../z2m/json';
import { ACCESS, accessOf, leafState } from './leaves';
import type { ActionBinding, DeviceModel, Expectation, StateBinding } from './model';
import { nameOf } from './names';

export interface Leaf {
  expose: Json;
  /** `light`, `cover`… for a feature of one; null for a value of its own. */
  group: string | null;
  part: string;
  key: string;
  property: string;
  /** `property` without the endpoint. */
  plainProperty: string;
  label: string;
}

export interface Built {
  states: DeviceModel['states'];
  actions: ActionBinding[];
  events: DeviceModel['events'];
}

const TIMEOUT_SECONDS = 20;
export const MOVE_TIMEOUT_SECONDS = 120;

export const same =
  (expected: unknown): Expectation['matches'] =>
  (raw) =>
    raw === expected;
export const any: Expectation['matches'] = () => true;
/** Something happened when the value was not known before either: it is the first report since. */
export const changed: Expectation['matches'] = (raw, before) => before === undefined || !isDeepStrictEqual(raw, before);

export function action(
  key: string,
  name: DeviceText,
  details: Partial<Omit<DeviceAction, 'key' | 'name'>> = {},
): DeviceAction {
  return { key, name, timeoutSeconds: TIMEOUT_SECONDS, confirms: true, ...details };
}

/** Of two actions with the same key in one part, the first one stays: nobody could tell them apart. */
export function addAction(built: Built, binding: ActionBinding): void {
  const { part } = binding;
  if (built.actions.some((entry) => entry.part === part && entry.action.key === binding.action.key)) return;
  built.actions.push(binding);
}

/** An action that writes one fixed value. */
export function addFixed(
  built: Built,
  { part, property }: Leaf,
  described: DeviceAction,
  value: unknown,
  expect: readonly Expectation[],
): void {
  addAction(built, {
    part,
    action: described,
    sets: [{ property, value: String(value) }],
    command: () => ({ payload: { [property]: value }, expect }),
  });
}

export const readable = (expose: Json): Pick<DeviceState, 'readable'> =>
  accessOf(expose) & ACCESS.readable ? { readable: true } : {};

/** As with actions, the first one stays. */
export function pushState(built: Built, binding: StateBinding): void {
  const { part, state } = binding;
  if (built.states.some((entry) => entry.part === part && entry.state.key === state.key)) return;
  built.states.push(binding);
}

/** `details` replace what the expose says about the state. */
export function addState(
  built: Built,
  { part, property, label }: Leaf,
  key: string,
  expose: Json,
  details: Partial<DeviceState> = {},
): void {
  if (!(accessOf(expose) & ACCESS.published)) return;
  const state = leafState(expose, key);
  if (!state) return;
  pushState(built, {
    part,
    property,
    decode: state.decode,
    reads: state.reads,
    state: {
      key,
      name: nameOf(key, label),
      ...state.shape,
      ...readable(expose),
      ...details,
    },
  });
}
