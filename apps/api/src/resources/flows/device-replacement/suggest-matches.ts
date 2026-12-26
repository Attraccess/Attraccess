// Which value, event or action of one device is probably which one of another. Only a suggestion that a person sees and
// can change: what a match may be used for is decided by `convert-node.ts`.
import type { MqttDeviceDefinition } from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import type { KeyMatch, MatchKind } from './matches';
import { mainWritten, writtenBy } from './mqtt-message';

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

function argumentNames(source: DeviceAction, target: DeviceAction, from?: string): Record<string, string> {
  const [given, taken] = [source.arguments ?? [], target.arguments ?? []];
  const names = given.flatMap(({ key }) => {
    if (taken.some((argument) => argument.key === key)) return [];
    const only = taken.length === 1 && (given.length === 1 || key === from) ? taken[0].key : undefined;
    return only ? [[key, only]] : [];
  });
  return Object.fromEntries(names);
}

/** The message of an MQTT action says more than its key: `on` can send OFF. */
function atMessage(entries: Entry<DeviceAction>[], sets: ReturnType<typeof mainWritten>['main']) {
  // Only a value that comes from whoever uses the action can be handed on.
  if (sets.argument) return atProperty(entries, sets.property);
  if (!/^state(_|$)/.test(sets.property)) return undefined;
  const endpoint = sets.property.slice('state_'.length);
  const wanted = sets.value.toLowerCase();
  return single(entries, ({ part, entry }) => entry.key === wanted && (!endpoint || part === endpoint));
}

function suggestAction(source: DeviceAction, from: Suggestable, to: Suggestable): KeyMatch | undefined {
  const entries = entriesOf(to.description.parts, (part) => part.actions);
  const defined = from.definition?.actions.find(({ key }) => key === source.key);
  const all = defined && writtenBy(defined, from.topic);
  const sets = all ? mainWritten(all).main : undefined;
  const found =
    (sets && atMessage(entries, sets)) ??
    single(entries, ({ entry }) => entry.key === source.key) ??
    single(entries, ({ entry }) => sameName(entry.name, source.name));
  if (!found) return undefined;
  const names = argumentNames(source, found.entry, sets?.argument);
  return { ...matchOf(found), ...(Object.keys(names).length ? { arguments: names } : {}) };
}

function suggestEvent(source: DeviceEvent, from: Suggestable, to: Suggestable): KeyMatch | undefined {
  const entries = entriesOf(to.description.parts, (part) => part.events);
  const defined = from.definition?.events.find(({ key }) => key === source.key);
  if (defined?.match) {
    // One message is one kind of an event; the event itself would be every kind of it.
    const { path, value } = defined.match;
    const isAction = path === 'action' || defined.topic.endsWith('/action');
    const found = isAction
      ? single(entries, ({ entry }) =>
          (entry.filters ?? []).some(
            ({ key, options }) => key === 'action' && options?.some((one) => one.value === value),
          ),
        )
      : undefined;
    if (found) return { ...matchOf(found), filters: { action: value } };
  }
  const same =
    single(entries, ({ entry }) => entry.key === source.key) ??
    single(entries, ({ entry }) => sameName(entry.name, source.name));
  return same && !(defined?.match && same.entry.filters?.length) ? matchOf(same) : undefined;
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
