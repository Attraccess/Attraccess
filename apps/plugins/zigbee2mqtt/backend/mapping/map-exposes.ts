// `definition.exposes` of Zigbee2MQTT as parts, states, actions and events. This is the only source of what a device
// can do.
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceArgument,
  type DeviceText,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { array, record, text, type Json } from '../z2m/json';
import { ACCESS, accessOf, choices, compositeArguments, leafArgument, leafState, valuesOf } from './leaves';
import type { ActionBinding, DeviceModel, Expectation } from './model';
import { nameOf, text as words } from './names';
import { holdsSecret } from './secrets';

type NumberArgument = Extract<DeviceArgument, { type: 'number' }>;

const TIMEOUT_SECONDS = 20;
const MOVE_TIMEOUT_SECONDS = 120;
const GROUPED = new Set(['light', 'switch', 'cover', 'lock', 'fan', 'climate']);

const COVER_GUARD = {
  text: words(
    'The cover moves. Check that nothing is in the way.',
    'Der Antrieb bewegt sich. Prüfen Sie, dass nichts im Weg ist.',
  ),
};
const LOCK_GUARD = {
  text: words('This changes a real lock.', 'Dies betätigt ein echtes Schloss.'),
};

interface Leaf {
  expose: Json;
  /** `light`, `cover`… for a feature of one; null for a value of its own. */
  group: string | null;
  part: string;
  key: string;
  property: string;
  label: string;
}

function leavesOf(exposes: readonly Json[]): Leaf[] {
  const leaf = (expose: Json, group: string | null, endpoint: string | null): Leaf[] => {
    const property = text(expose['property'], 100);
    const key = text(expose['name'], 100) ?? property;
    if (!property || !key || holdsSecret(expose)) return [];
    const part = text(expose['endpoint'], 40) ?? endpoint ?? MAIN_DEVICE_PART;
    return [{ expose, group, part, key, property, label: text(expose['label'], 100) ?? key }];
  };
  return exposes.flatMap((expose) => {
    const type = text(expose['type'], 40) ?? '';
    if (!GROUPED.has(type)) return leaf(expose, null, null);
    const endpoint = text(expose['endpoint'], 40);
    return array(expose['features']).flatMap((feature) => {
      const entry = record(feature);
      return entry ? leaf(entry, type, endpoint) : [];
    });
  });
}

const same =
  (expected: unknown) =>
  (raw: unknown): boolean =>
    raw === expected;
const any = (): boolean => true;

function action(
  key: string,
  name: DeviceText,
  details: Partial<Omit<DeviceAction, 'key' | 'name'>> = {},
): DeviceAction {
  return { key, name, timeoutSeconds: TIMEOUT_SECONDS, confirms: true, ...details };
}

/** An action that writes one fixed value. */
const fixed = (
  part: string,
  described: DeviceAction,
  property: string,
  value: unknown,
  expect: readonly Expectation[],
) => ({
  part,
  action: described,
  command: () => ({ payload: { [property]: value }, expect }),
});

interface Built {
  states: DeviceModel['states'];
  actions: ActionBinding[];
  events: DeviceModel['events'];
}

function switchState({ expose, part, property }: Leaf, built: Built): void {
  const on = expose['value_on'] ?? 'ON';
  const off = expose['value_off'] ?? 'OFF';
  const toggle = expose['value_toggle'] ?? 'TOGGLE';
  addState(built, part, 'on', property, expose);
  if (!(accessOf(expose) & ACCESS.settable)) return;
  built.actions.push(
    fixed(part, action('on', words('Turn on', 'Einschalten')), property, on, [{ property, matches: same(on) }]),
    fixed(part, action('off', words('Turn off', 'Ausschalten')), property, off, [{ property, matches: same(off) }]),
    fixed(part, action('toggle', words('Toggle', 'Umschalten')), property, toggle, [{ property, matches: any }]),
  );
}

function lockState({ expose, part, property }: Leaf, built: Built): void {
  const locked = expose['value_on'] ?? 'LOCK';
  const unlocked = expose['value_off'] ?? 'UNLOCK';
  addState(built, part, 'locked', property, { ...expose, value_on: locked, value_off: unlocked });
  if (!(accessOf(expose) & ACCESS.settable)) return;
  const guard = LOCK_GUARD;
  built.actions.push(
    fixed(part, action('lock', words('Lock', 'Verriegeln'), { guard }), property, locked, [
      { property, matches: same(locked) },
    ]),
    fixed(part, action('unlock', words('Unlock', 'Entriegeln'), { guard }), property, unlocked, [
      { property, matches: same(unlocked) },
    ]),
  );
}

/** A cover reports where it is, not the command it was given. */
function coverCommands({ expose, part, property }: Leaf, built: Built, moved: string): void {
  if (!(accessOf(expose) & ACCESS.settable)) return;
  const expect = [
    { property, matches: any },
    { property: moved, matches: any },
  ];
  const described = (key: string, name: DeviceText) => action(key, name, { guard: COVER_GUARD });
  const values = valuesOf(expose);
  for (const [value, key, name] of [
    ['OPEN', 'open', words('Open', 'Öffnen')],
    ['CLOSE', 'close', words('Close', 'Schließen')],
    ['STOP', 'stop', words('Stop', 'Anhalten')],
  ] as const) {
    if (values.includes(value)) built.actions.push(fixed(part, described(key, name), property, value, expect));
  }
}

function addState(built: Built, part: string, key: string, property: string, expose: Json): void {
  if (!(accessOf(expose) & ACCESS.published)) return;
  if (built.states.some((entry) => entry.part === part && entry.state.key === key)) return;
  const state = leafState(expose, key);
  if (!state) return;
  built.states.push({
    part,
    property,
    decode: state.decode,
    state: {
      key,
      name: nameOf(key, text(expose['label'], 100) ?? key),
      ...state.shape,
      ...(accessOf(expose) & ACCESS.readable ? { readable: true } : {}),
    },
  });
}

/** Brightness in percent: Zigbee2MQTT counts to 254. */
function brightness({ expose, part, property }: Leaf, built: Built): void {
  const full = typeof expose['value_max'] === 'number' && expose['value_max'] > 0 ? expose['value_max'] : 254;
  const percent = (raw: unknown) => (typeof raw === 'number' ? Math.round((raw / full) * 100) : null);
  const name = nameOf('brightness', 'Brightness');
  const shape = { key: 'brightness', name, type: 'number' as const, unit: '%', min: 0, max: 100 };
  if (accessOf(expose) & ACCESS.published) {
    built.states.push({
      part,
      property,
      decode: percent,
      state: { ...shape, ...(accessOf(expose) & ACCESS.readable ? { readable: true } : {}) },
    });
  }
  if (!(accessOf(expose) & ACCESS.settable)) return;
  built.actions.push({
    part,
    action: action('brightness', words('Set brightness', 'Helligkeit einstellen'), {
      arguments: [{ ...shape, min: 1, step: 1, required: true, control: 'slider' }],
    }),
    command: (args) => {
      const raw = Math.round((Number(args['brightness']) / 100) * full);
      return { payload: { [property]: raw }, expect: [{ property, matches: same(raw) }] };
    },
  });
}

/** Kelvin here, mired on the wire. */
function colorTemperature({ expose, part, property }: Leaf, built: Built): void {
  const kelvin = (mired: unknown) => (typeof mired === 'number' && mired > 0 ? Math.round(1_000_000 / mired) : null);
  const min = kelvin(expose['value_max']) ?? 2000;
  const max = kelvin(expose['value_min']) ?? 6500;
  const shape = { key: 'color_temp', name: nameOf('color_temp', ''), type: 'number' as const, unit: 'K', min, max };
  if (accessOf(expose) & ACCESS.published) {
    built.states.push({
      part,
      property,
      decode: kelvin,
      state: { ...shape, ...(accessOf(expose) & ACCESS.readable ? { readable: true } : {}) },
    });
  }
  if (!(accessOf(expose) & ACCESS.settable)) return;
  built.actions.push({
    part,
    action: action('color_temp', words('Set color temperature', 'Farbtemperatur einstellen'), {
      arguments: [{ ...shape, required: true, control: 'colorTemperature' }],
    }),
    command: (args) => {
      const value = Number(args['color_temp']);
      if (!(value > 0)) return 'argument_invalid';
      // A light clamps what it cannot show, so any report of the value counts.
      return { payload: { [property]: Math.round(1_000_000 / value) }, expect: [{ property, matches: any }] };
    },
  });
}

function color({ expose, part, property }: Leaf, built: Built): void {
  if (!(accessOf(expose) & ACCESS.settable)) return;
  if (built.actions.some((entry) => entry.part === part && entry.action.key === 'color')) return;
  built.actions.push({
    part,
    action: action('color', words('Set color', 'Farbe einstellen'), {
      arguments: [{ key: 'color', name: nameOf('color', ''), type: 'color', required: true }],
    }),
    command: (args) => {
      const hex = String(args['color']);
      if (!/^#[0-9a-f]{6}$/i.test(hex)) return 'argument_invalid';
      // The light reports its own color space: any report of it counts.
      return { payload: { [property]: { hex } }, expect: [{ property, matches: any }] };
    },
  });
}

/** A value Zigbee2MQTT describes, with nothing special about it. */
function plain(leaf: Leaf, built: Built): void {
  const { expose, part, key, property, label } = leaf;
  const access = accessOf(expose);
  const name = nameOf(key, label);
  if (expose['type'] === 'composite') {
    const fields = compositeArguments(expose);
    if (!fields.length || !(access & ACCESS.settable)) return;
    built.actions.push({
      part,
      action: action(key, name, {
        confirms: false,
        arguments: fields.map(({ argument }) => argument),
      }),
      command: (args) => {
        const value = Object.fromEntries(
          fields.flatMap((field) =>
            args[field.property] === undefined ? [] : [[field.property, field.encode(args[field.property])]],
          ),
        );
        return Object.keys(value).length ? { payload: { [property]: value }, expect: [] } : 'argument_missing';
      },
    });
    return;
  }
  addState(built, part, key, property, expose);
  if (!(access & ACCESS.settable)) return;
  const written = leafArgument(expose, key, name, true);
  if (!written) return;
  built.actions.push({
    part,
    action: action(key, words(`Set: ${name.en}`, `${name.de} einstellen`), {
      arguments: [written.argument],
      // Without a report of the value nobody can tell.
      confirms: (access & ACCESS.published) !== 0,
    }),
    command: (args: Record<string, DeviceValue>) => {
      const value = written.encode(args[key]);
      return {
        payload: { [property]: value },
        expect: access & ACCESS.published ? [{ property, matches: same(value) }] : [],
      };
    },
  });
}

function build(leaf: Leaf, leaves: readonly Leaf[], built: Built): void {
  const { expose, group, part, key, property } = leaf;
  if (key === 'action' && group === null && expose['type'] === 'enum') {
    built.events.push({
      part,
      property,
      event: {
        key: 'action',
        name: nameOf('action', 'Action'),
        filters: [{ key: 'action', name: words('Kind', 'Art'), type: 'choice', options: choices(valuesOf(expose)) }],
      },
    });
  } else if (key === 'state' && expose['type'] === 'binary' && group === 'lock') lockState(leaf, built);
  else if (key === 'state' && expose['type'] === 'binary') switchState(leaf, built);
  else if (key === 'state' && group === 'cover') {
    const position = leaves.find((other) => other.part === part && other.group === group && other.key === 'position');
    coverCommands(leaf, built, position?.property ?? property);
  } else if (key === 'brightness' && group === 'light') brightness(leaf, built);
  else if (key === 'color_temp' && group === 'light') colorTemperature(leaf, built);
  else if ((key === 'color_xy' || key === 'color_hs') && group === 'light') color(leaf, built);
  else plain(leaf, built);
}

/** The unit follows the label, so what the numbers mean is said below the field, not in its name. */
function positionArgument(argument: NumberArgument): NumberArgument {
  const slider = { ...argument, control: 'position' as const };
  if (argument.key !== 'position') return slider;
  return {
    ...slider,
    name: words('Position', 'Position'),
    description: words('0 % closed, 100 % open', '0 % geschlossen, 100 % offen'),
  };
}

/** `position` and `tilt` of a cover move it: their actions warn, take longer and ask for a position. */
function moving(entry: ActionBinding): ActionBinding {
  const key = entry.action.key;
  return {
    ...entry,
    action: {
      ...entry.action,
      name: key === 'position' ? words('Move to position', 'Auf Position fahren') : words('Tilt', 'Neigen'),
      guard: COVER_GUARD,
      timeoutSeconds: MOVE_TIMEOUT_SECONDS,
      arguments: entry.action.arguments?.map((argument) =>
        argument.type === 'number' ? positionArgument(argument) : argument,
      ),
    },
  };
}

const partName = (key: string): DeviceText =>
  key === MAIN_DEVICE_PART ? words('Device', 'Gerät') : words(`Channel ${key}`, `Kanal ${key}`);

export function mapExposes(exposes: readonly Json[]): DeviceModel {
  const built: Built = { states: [], actions: [], events: [] };
  const leaves = leavesOf(exposes);
  for (const leaf of leaves) build(leaf, leaves, built);
  const moves = new Set(
    leaves.filter((leaf) => leaf.group === 'cover' && leaf.key !== 'state').map((leaf) => `${leaf.part}/${leaf.key}`),
  );
  const actions = built.actions.map((entry) =>
    moves.has(`${entry.part}/${entry.action.key}`) ? moving(entry) : entry,
  );
  return assemble({ ...built, actions });
}

export function assemble({ states, actions, events }: Built): DeviceModel {
  const all = [...states, ...actions, ...events];
  const keys = [...new Set(all.map((entry) => entry.part))].sort(
    (a, b) => Number(b === MAIN_DEVICE_PART) - Number(a === MAIN_DEVICE_PART) || a.localeCompare(b),
  );
  const parts = keys.map((key) => {
    const own = actions.filter((entry) => entry.part === key).map((entry) => entry.action);
    const happened = events.filter((entry) => entry.part === key).map((entry) => entry.event);
    return {
      key,
      name: partName(key),
      ...(key === MAIN_DEVICE_PART && keys.length > 1 && !own.length && !happened.length ? { secondary: true } : {}),
      states: states.filter((entry) => entry.part === key).map((entry) => entry.state),
      events: happened,
      actions: own,
    };
  });
  return { parts, states, actions, events };
}
