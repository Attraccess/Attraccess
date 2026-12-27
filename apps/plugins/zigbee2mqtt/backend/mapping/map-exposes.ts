// `definition.exposes` of Zigbee2MQTT as parts, states, actions and events. This is the only source of what a device
// can do.
import {
  MAIN_DEVICE_PART,
  type DeviceAction,
  type DeviceState,
  type DeviceText,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { array, record, text, type Json } from '../z2m/json';
import { action, addAction, addState, same, type Built, type Leaf } from './build';
import { coverState, moving } from './covers';
import { ACCESS, accessOf, choices, compositeArguments, leafArgument, valuesOf } from './leaves';
import { brightness, color, colorTemperature } from './lights';
import type { ActionBinding, DeviceModel, StateBinding } from './model';
import { humanized, nameOf, text as words } from './names';
import { holdsSecret } from './secrets';
import { lockState, switchState } from './switches';

const GROUPED = new Set(['light', 'switch', 'cover', 'lock', 'fan', 'climate']);

function leavesOf(exposes: readonly Json[]): Leaf[] {
  const leaf = (expose: Json, group: string | null, parent: string | null): Leaf[] => {
    const property = text(expose['property'], 100);
    const key = text(expose['name'], 100) ?? property;
    if (!property || !key || holdsSecret(expose)) return [];
    const endpoint = text(expose['endpoint'], 40) ?? parent;
    const suffix = `_${endpoint}`;
    const plainProperty = endpoint && property.endsWith(suffix) ? property.slice(0, -suffix.length) : property;
    const label = text(expose['label'], 100) ?? key;
    return [{ expose, group, part: endpoint ?? MAIN_DEVICE_PART, key, property, plainProperty, label }];
  };
  const leaves = exposes.flatMap((expose) => {
    const type = text(expose['type'], 40) ?? '';
    if (!GROUPED.has(type)) return leaf(expose, null, null);
    const endpoint = text(expose['endpoint'], 40);
    return array(expose['features']).flatMap((feature) => {
      const entry = record(feature);
      return entry ? leaf(entry, type, endpoint) : [];
    });
  });
  return apart(leaves);
}

/** Of several leaves that are called the same in one part, each is called as its property; the first keeps its name. */
function apart(leaves: Leaf[]): Leaf[] {
  const first = new Map<string, string>();
  return leaves.map((leaf) => {
    const place = `${leaf.part}/${leaf.key}`;
    const known = first.get(place);
    if (known === undefined) first.set(place, leaf.property);
    if (known === undefined || known === leaf.property || leaf.key === 'state') return leaf;
    return { ...leaf, key: leaf.plainProperty, label: humanized(leaf.plainProperty) };
  });
}

function composite({ expose, part, key, property, label }: Leaf, built: Built): void {
  const fields = compositeArguments(expose);
  if (!fields.length || !(accessOf(expose) & ACCESS.settable)) return;
  addAction(built, {
    part,
    action: action(key, nameOf(key, label), {
      confirms: false,
      arguments: fields.map(({ argument }) => argument),
    }),
    // On and off have texts of their own, which a message with the argument would not say.
    ...(fields.some(({ argument }) => argument.type === 'boolean')
      ? {}
      : { sets: fields.map((field) => ({ property: `${property}.${field.property}`, argument: field.argument.key })) }),
    command: (args) => {
      const value = Object.fromEntries(
        fields.flatMap((field) =>
          args[field.property] === undefined ? [] : [[field.property, field.encode(args[field.property])]],
        ),
      );
      return Object.keys(value).length ? { payload: { [property]: value }, expect: [] } : 'argument_missing';
    },
  });
}

/** A value Zigbee2MQTT describes, with nothing special about it. */
function plain(leaf: Leaf, built: Built): void {
  const { expose, part, key, property, label } = leaf;
  const access = accessOf(expose);
  const name = nameOf(key, label);
  addState(built, leaf, key, expose);
  if (!(access & ACCESS.settable)) return;
  const written = leafArgument(expose, key, name, true);
  if (!written) return;
  addAction(built, {
    part,
    action: action(key, words(`Set: ${name.en}`, `${name.de} einstellen`), {
      arguments: [written.argument],
      // Without a report of the value nobody can tell.
      confirms: (access & ACCESS.published) !== 0,
    }),
    // On and off have texts of their own, which a message with the argument would not say.
    ...(written.argument.type === 'boolean' ? {} : { sets: [{ property, argument: key }] }),
    command: (args: Record<string, DeviceValue>) => {
      const value = written.encode(args[key]);
      return {
        payload: { [property]: value },
        expect: access & ACCESS.published ? [{ property, matches: same(value) }] : [],
      };
    },
  });
}

function happened({ expose, part, property }: Leaf, built: Built): void {
  if (built.events.some((entry) => entry.part === part)) return;
  built.events.push({
    part,
    property,
    event: {
      key: 'action',
      name: nameOf('action', 'Action'),
      filters: [{ key: 'action', name: words('Kind', 'Art'), type: 'choice', options: choices(valuesOf(expose)) }],
    },
  });
}

function build(leaf: Leaf, leaves: readonly Leaf[], built: Built): void {
  const { expose, group, part, key } = leaf;
  const type = expose['type'];
  if (type === 'composite') {
    if (group === 'light' && (key === 'color_xy' || key === 'color_hs')) return color(leaf, built);
    return composite(leaf, built);
  }
  if (key === 'action' && group === null && type === 'enum') return happened(leaf, built);
  if (key === 'state' && type === 'binary') return group === 'lock' ? lockState(leaf, built) : switchState(leaf, built);
  if (key === 'state' && group === 'cover') {
    const position = leaves.find((other) => other.part === part && other.group === group && other.key === 'position');
    return coverState(leaf, built, position?.property ?? null);
  }
  if (key === 'brightness' && group === 'light') return brightness(leaf, built);
  if (key === 'color_temp' && group === 'light') return colorTemperature(leaf, built);
  return plain(leaf, built);
}

const partName = (key: string): DeviceText =>
  key === MAIN_DEVICE_PART ? words('Device', 'Gerät') : words(`Channel ${key}`, `Kanal ${key}`);

export function mapExposes(exposes: readonly Json[]): DeviceModel {
  const built: Built = { states: [], actions: [], events: [] };
  const leaves = leavesOf(exposes);
  for (const leaf of leaves) {
    const [states, actions] = [built.states.length, built.actions.length];
    build(leaf, leaves, built);
    const { category } = leaf.expose;
    if (category !== 'config' && category !== 'diagnostic') continue;
    for (const entry of [...built.states.slice(states), ...built.actions.slice(actions)]) entry.category = category;
  }
  const moves = new Set(
    leaves.filter((leaf) => leaf.group === 'cover' && leaf.key !== 'state').map((leaf) => `${leaf.part}/${leaf.key}`),
  );
  const actions = built.actions.map((entry) =>
    moves.has(`${entry.part}/${entry.action.key}`) ? moving(entry) : entry,
  );
  return assemble({ ...built, actions });
}

const describedState = ({ state, property, reads }: StateBinding): DeviceState => ({
  ...state,
  mqtt: { property, ...reads },
});
const describedAction = ({ action: described, sets }: ActionBinding): DeviceAction =>
  sets ? { ...described, mqtt: sets } : described;

export function assemble({ states, actions, events }: Built): DeviceModel {
  const all = [...states, ...actions, ...events];
  const keys = [...new Set(all.map((entry) => entry.part))].sort(
    (a, b) => Number(b === MAIN_DEVICE_PART) - Number(a === MAIN_DEVICE_PART) || a.localeCompare(b),
  );
  const parts = keys.map((key) => {
    const own = actions.filter((entry) => entry.part === key).map(describedAction);
    const occurring = events.filter((entry) => entry.part === key).map((entry) => entry.event);
    return {
      key,
      name: partName(key),
      ...(key === MAIN_DEVICE_PART && keys.length > 1 && !own.length && !occurring.length ? { secondary: true } : {}),
      states: states.filter((entry) => entry.part === key).map(describedState),
      events: occurring,
      actions: own,
    };
  });
  return { parts, states, actions, events };
}
