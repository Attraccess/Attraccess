// Which value, event or action of one device is probably which one of another. Only a suggestion that a person sees and
// can change: what a match may be used for is decided by `convert-node.ts`.
import type { MqttDeviceAction, MqttDeviceDefinition } from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import type { KeyMatch, MatchKind } from './matches';

export interface Suggestable {
  description: DeviceDescription;
  /** Of an MQTT device: its topics and messages say more than its keys. */
  definition?: MqttDeviceDefinition;
  /** Where the other device is on the MQTT server. */
  topic?: string;
}

type Named = { key: string; name: DeviceText };
type Entry<T> = { part: string; entry: T };

const entriesOf = <T>(parts: readonly DevicePart[], list: (part: DevicePart) => readonly T[]): Entry<T>[] =>
  parts.flatMap((part) => list(part).map((entry) => ({ part: part.key, entry })));

const sameName = (a: DeviceText, b: DeviceText) =>
  [a.en, a.de].some((text) => [b.en, b.de].some((other) => text.toLowerCase() === other.toLowerCase()));

/** The only entry that passes, else the only one of the main part. */
function single<T>(entries: Entry<T>[], passes: (entry: Entry<T>) => boolean): Entry<T> | undefined {
  const found = entries.filter(passes);
  const main = found.filter(({ part }) => part === 'main');
  return found.length === 1 ? found[0] : main.length === 1 ? main[0] : undefined;
}

/** The one at `property` of the endpoint, as Zigbee2MQTT names them: `state_l1` is the `state` of the part `l1`. */
function atProperty<T extends Named>(entries: Entry<T>[], property: string): Entry<T> | undefined {
  const keys = (key: string) => (property === 'state' ? [key === 'on', key === 'state'] : [key === property]);
  return (
    single(entries, ({ entry }) => keys(entry.key).some(Boolean)) ??
    entries.find(({ part, entry }) => property.endsWith(`_${part}`) && property === `${entry.key}_${part}`) ??
    entries.find(({ part, entry }) => entry.key === 'on' && property === `state_${part}`)
  );
}

const matchOf = ({ part, entry }: Entry<Named>): KeyMatch => ({ part, key: entry.key });

function suggestState(source: DeviceState, from: Suggestable, to: Suggestable): KeyMatch | undefined {
  const entries = entriesOf(to.description.parts, (part) => part.states).filter(
    ({ entry }) => entry.type === source.type,
  );
  const path = from.definition?.states.find(({ key }) => key === source.key)?.path;
  const found =
    single(entries, ({ entry }) => entry.key === source.key) ??
    (path ? atProperty(entries, path) : undefined) ??
    single(entries, ({ entry }) => sameName(entry.name, source.name));
  return found && matchOf(found);
}

/** What the message of an MQTT action sets, such as `state` to `ON`; null when it says no single thing. */
function written({ request }: MqttDeviceAction, address: string | undefined) {
  if (!address || !request.topic.startsWith(`${address}/`)) return null;
  const levels = request.topic.slice(address.length + 1).split('/');
  // `<device>/set`, `<device>/<endpoint>/set` or `<device>/set/<property>`.
  const at = levels.indexOf('set');
  if (at < 0 || at > 1 || levels.length > at + 2) return null;
  const endpoint = at === 1 ? levels[0] : undefined;
  const own = levels[at + 1];
  const argument = /\{\{\s*args\.([A-Za-z0-9_-]+)/;
  let property = own ?? null;
  let value: string = request.payload;
  const object = /^\s*\{\s*"([A-Za-z0-9_]+)"\s*:\s*"?(.*?)"?\s*\}\s*$/s.exec(request.payload);
  if (object && !own) [, property, value] = object;
  // A bare ON or OFF on `set` switches the device.
  if (!property && /^(on|off|toggle)$/i.test(value.trim())) property = 'state';
  if (!property) return null;
  return {
    property: endpoint ? `${property}_${endpoint}` : property,
    value: value.trim(),
    argument: argument.exec(value)?.[1],
  };
}

function argumentNames(source: DeviceAction, target: DeviceAction, from?: string): Record<string, string> {
  const [given, taken] = [source.arguments ?? [], target.arguments ?? []];
  const names = given.flatMap(({ key }) => {
    if (taken.some((argument) => argument.key === key)) return [];
    const only = taken.length === 1 && (given.length === 1 || key === from) ? taken[0].key : undefined;
    return only ? [[key, only]] : [];
  });
  return Object.fromEntries(names);
}

function suggestAction(source: DeviceAction, from: Suggestable, to: Suggestable): KeyMatch | undefined {
  const entries = entriesOf(to.description.parts, (part) => part.actions);
  const defined = from.definition?.actions.find(({ key }) => key === source.key);
  const sets = defined ? written(defined, from.topic) : null;
  const switches = sets && /^state(_|$)/.test(sets.property) && /^(on|off|toggle)$/i.test(sets.value) && !sets.argument;
  let found = single(entries, ({ entry }) => entry.key === source.key);
  if (!found && switches) {
    const endpoint = sets.property.slice('state_'.length);
    const wanted = sets.value.toLowerCase();
    found = single(entries, ({ part, entry }) => entry.key === wanted && (!endpoint || part === endpoint));
  }
  // Only a value that comes from whoever uses the action can be handed on.
  if (!found && sets?.argument) found = atProperty(entries, sets.property);
  found ??= single(entries, ({ entry }) => sameName(entry.name, source.name));
  if (!found) return undefined;
  const names = argumentNames(source, found.entry, sets?.argument);
  return { ...matchOf(found), ...(Object.keys(names).length ? { arguments: names } : {}) };
}

function suggestEvent(source: DeviceEvent, from: Suggestable, to: Suggestable): KeyMatch | undefined {
  const entries = entriesOf(to.description.parts, (part) => part.events);
  const same =
    single(entries, ({ entry }) => entry.key === source.key) ??
    single(entries, ({ entry }) => sameName(entry.name, source.name));
  if (same) return matchOf(same);
  const defined = from.definition?.events.find(({ key }) => key === source.key);
  const isAction = defined?.match && (defined.match.path === 'action' || defined.topic.endsWith('/action'));
  if (!isAction) return undefined;
  const value = defined.match?.value as string;
  const found = single(entries, ({ entry }) =>
    (entry.filters ?? []).some(({ key, options }) => key === 'action' && options?.some((one) => one.value === value)),
  );
  return found && { ...matchOf(found), filters: { action: value } };
}

const LISTS = { states: 'states', actions: 'actions', events: 'events' } as const;
const SUGGEST = { states: suggestState, actions: suggestAction, events: suggestEvent } as const;

/** The value, event or action `key` of the replaced device, and what of the other one is probably the same. */
export function suggestion(kind: MatchKind, key: string, from: Suggestable, to: Suggestable) {
  const [entry] = from.description.parts.flatMap((part) =>
    (part[LISTS[kind]] as readonly Named[]).filter((one) => one.key === key),
  );
  if (!entry) return { entry: null, match: undefined };
  const suggest = SUGGEST[kind] as (source: Named, from: Suggestable, to: Suggestable) => KeyMatch | undefined;
  return { entry, match: suggest(entry, from, to) };
}
