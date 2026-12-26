// Which value, event or action of one device is probably which one of another. Only a suggestion that a person sees and
// can change: what a match may be used for is decided by `convert-node.ts`.
import type { MqttDeviceAction, MqttDeviceDefinition } from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DeviceMqttWrite,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import type { KeyMatch, MatchKind } from './matches';
import { ACTION_FIELD, hearsGestures, isReport, sameRequest } from './mqtt-meaning';
import { fieldAt, originOf, writtenBy, type MqttOrigin, type Written } from './mqtt-message';
import { ConflictError } from './node-conflict';

export interface Suggestable {
  description: DeviceDescription;
  /** Of an MQTT device: its topics and messages say more than its keys. */
  definition?: MqttDeviceDefinition;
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

const matchOf = ({ part, entry }: Entry<Named>): KeyMatch => ({ part, key: entry.key });

const sameKeyOrName = <T extends Named>(entries: Entry<T>[], source: Named): Entry<T> | undefined =>
  single(entries, ({ entry }) => entry.key === source.key) ??
  single(entries, ({ entry }) => sameName(entry.name, source.name));

function suggestState(source: DeviceState, from: Suggestable, to: DeviceDescription): KeyMatch | undefined {
  const entries = entriesOf(to.parts, (part) => part.states);
  const origin = originOf(from.definition, to);
  const defined = from.definition?.states.find(({ key }) => key === source.key);
  const field = defined && origin ? fieldAt(defined.source.topic, defined.path, origin) : null;
  const atField = field ? single(entries, ({ entry }) => entry.mqtt?.property === field) : undefined;
  if (atField || origin?.own) return atField && matchOf(atField);
  const found = sameKeyOrName(
    entries.filter(({ entry }) => entry.type === source.type),
    source,
  );
  return found && matchOf(found);
}

type Names = Record<string, string>;
const withNames = (match: KeyMatch, names: Names): KeyMatch =>
  Object.keys(names).length ? { ...match, arguments: names } : match;

/** The only argument on both is the same one, whatever it is called. */
function onlyArgument({ arguments: given = [] }: DeviceAction, { arguments: taken = [] }: DeviceAction): Names {
  const isOther = given.length === 1 && taken.length === 1 && given[0].key !== taken[0].key;
  return isOther ? { [given[0].key]: taken[0].key } : {};
}

/** The arguments under the names of the action that takes them for the same fields. */
function fieldNames(all: readonly Written[], { mqtt = [] }: DeviceAction): Names {
  const names = all.flatMap(({ property, argument }) => {
    const other = mqtt.find((write) => write.property === property)?.argument;
    return argument && other && other !== argument ? [[argument, other]] : [];
  });
  return Object.fromEntries(names);
}

const sendsSame = (defined: MqttDeviceAction, target: DeviceAction, all: readonly Written[], origin: MqttOrigin) => {
  try {
    sameRequest(defined, target, fieldNames(all, target), origin);
    return true;
  } catch (error) {
    if (error instanceof ConflictError) return false;
    throw error;
  }
};

/** What the message is about: the value somebody gives, else what it switches. */
const mainOf = (all: readonly Written[]): Written =>
  all.find(({ argument }) => argument) ?? all.find(({ property }) => /^state(_|$)/.test(property)) ?? all[0];

/** The action with the same message, else one that is about the same: then the reason says what is different. */
function atMessage(entries: Entry<DeviceAction>[], all: readonly Written[], passes: (entry: DeviceAction) => boolean) {
  const main = mainOf(all);
  const isAbout = (write: DeviceMqttWrite) =>
    !write.implied &&
    write.property === main.property &&
    (main.argument === undefined
      ? write.argument !== undefined || main.value.toLowerCase() === write.value?.toLowerCase()
      : write.argument !== undefined);
  return (
    single(entries, ({ entry }) => passes(entry)) ?? single(entries, ({ entry }) => entry.mqtt?.some(isAbout) ?? false)
  );
}

function suggestAction(source: DeviceAction, from: Suggestable, to: DeviceDescription): KeyMatch | undefined {
  const entries = entriesOf(to.parts, (part) => part.actions);
  const origin = originOf(from.definition, to);
  const defined = from.definition?.actions.find(({ key }) => key === source.key);
  // `on` can send OFF: where the message says what it does, the key says nothing.
  if (defined && origin?.own) {
    const all = writtenBy(defined, origin);
    const found = all && atMessage(entries, all, (entry) => sendsSame(defined, entry, all, origin));
    return found ? withNames(matchOf(found), fieldNames(all, found.entry)) : undefined;
  }
  const found = sameKeyOrName(entries, source);
  return found && withNames(matchOf(found), onlyArgument(source, found.entry));
}

function suggestEvent(source: DeviceEvent, from: Suggestable, to: DeviceDescription): KeyMatch | undefined {
  const entries = entriesOf(to.parts, (part) => part.events);
  const origin = originOf(from.definition, to);
  const defined = from.definition?.events.find(({ key }) => key === source.key);
  if (defined && origin && hearsGestures(defined, origin)) {
    const value = defined.match?.value;
    const has = ({ entry }: Entry<DeviceEvent>) =>
      (entry.filters ?? []).some(
        ({ key, options }) =>
          key === ACTION_FIELD && (value === undefined || options?.some((option) => option.value === value)),
      );
    const found = single(entries, has);
    // One message is one kind of an event; the event itself would be every kind of it.
    if (found) return { ...matchOf(found), ...(value === undefined ? {} : { filters: { [ACTION_FIELD]: value } }) };
  }
  // Every message of a topic is hardly the press of a button.
  if (origin && (origin.own || !defined?.match || isReport(defined, origin))) return undefined;
  const same = sameKeyOrName(entries, source);
  return same && !(defined?.match && same.entry.filters?.length) ? matchOf(same) : undefined;
}

const LISTS = { states: 'states', actions: 'actions', events: 'events' } as const;
const SUGGEST = { states: suggestState, actions: suggestAction, events: suggestEvent } as const;

/** The value, event or action `key` of the replaced device, and what of the other one is probably the same. */
export function suggestion(kind: MatchKind, key: string, from: Suggestable, to: DeviceDescription) {
  const [entry] = from.description.parts.flatMap((part) =>
    (part[LISTS[kind]] as readonly Named[]).filter((one) => one.key === key),
  );
  if (!entry) return { entry: null, match: undefined };
  const suggest = SUGGEST[kind] as (source: Named, from: Suggestable, to: DeviceDescription) => KeyMatch | undefined;
  return { entry, match: suggest(entry, from, to) };
}
