// What a saved node that names one device looks like for another one that does the same. Nothing is guessed: whatever
// could mean something else on the other device is a conflict, and the flow stays as it is.
import {
  healthIdentifierOf,
  isCustomDeviceProvider,
  ResourceFlowNodeType,
  type MqttDeviceDefinition,
} from '@attraccess/application-models';
import type {
  DeviceAction,
  DeviceArgument,
  DeviceDescription,
  DeviceEvent,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { deviceNodeKindOf } from '../../../devices/flow/device-node-kind';
import { settingErrors } from '../../../devices/flow/device-node-validation';
import { argumentValue, isMissing, isTemplate, valueWhenEmpty } from '../../../devices/model/arguments';
import { partOf } from '../../../devices/model/device-model';
import {
  actionKeyOf,
  ARGUMENT_PREFIX,
  eventKeyOf,
  FILTER_PREFIX,
  partKeyOf,
  partKeysOf,
  waitForOf,
  type Config,
  type DeviceRef,
} from '../../../devices/model/node-config';

import type { KeyMatch, Matches, MatchKind } from './matches';
import { sameHealth, sameLifetime, sameMessage, sameRequest, sameValue } from './mqtt-meaning';
import { originOf, type MqttOrigin } from './mqtt-message';
import { conflict, ConflictError, type NodeConflict } from './node-conflict';

const HEALTH_SET_NODE: string = ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET;

export interface Replacement {
  /** `definition`: of an MQTT device, whose topics and messages say what its description does not. */
  from: { device: DeviceRef; description: DeviceDescription; definition?: MqttDeviceDefinition };
  to: { device: DeviceRef; description: DeviceDescription };
  /** Part keys of `from` to those of `to`; a part not listed keeps its key. */
  parts: Readonly<Record<string, string>>;
  /** For what is called differently on `to`: matched by a person. A match makes nothing mean the same. */
  matches?: Matches;
  /** A person accepts that a step that ignored a lost connection to the MQTT server does not any more. */
  dropIgnoreConnectionLoss?: boolean;
}

export type ConvertedNode = { data: Record<string, unknown> } | { conflict: NodeConflict };

/** Whether a saved node names the replaced device, as a device node or as the health entry of the simple mode. */
export function namesDevice(
  { type, data }: { type: string; data: Config },
  { provider, deviceId }: DeviceRef,
): boolean {
  if (type === HEALTH_SET_NODE) return data.identifier === healthIdentifierOf(provider, deviceId);
  return deviceNodeKindOf(type) !== null && data.provider === provider && data.deviceId === deviceId;
}

const targetPartOf = ({ parts }: Replacement, key: string, match?: KeyMatch): string =>
  match?.part ?? parts[key] ?? key;

const sourcePart = ({ from }: Replacement, key: string): DevicePart =>
  partOf(from.description, key) ??
  conflict('part_unknown', `The device has no part "${key}".`, `Das Gerät hat keinen Teil „${key}“.`);

function otherPart(replacement: Replacement, source: DevicePart, match?: KeyMatch): DevicePart {
  return (
    partOf(replacement.to.description, targetPartOf(replacement, source.key, match)) ??
    conflict(
      'part_missing',
      `The replacement device has nothing like "${source.name.en}".`,
      `Das Ersatzgerät hat nichts wie „${source.name.de}“.`,
    )
  );
}

/** What a person matched, undefined when nobody was asked. Null says that nothing stands for it. */
function matchOf(match: KeyMatch | null | undefined, { name }: { name: DeviceText }): KeyMatch | undefined {
  if (match === null)
    return conflict('not_matched', `Nothing is matched to "${name.en}".`, `„${name.de}“ ist nichts zugeordnet.`);
  return match;
}

/** `wanted` is what the replaced device calls it, when the replacement device is searched: people know it by name. */
const find = <T extends { key: string; name: DeviceText }>(
  list: readonly T[],
  key: string,
  what: readonly [en: string, de: string],
  wanted?: { name: DeviceText },
): T => {
  const found = list.find((entry) => entry.key === key);
  if (found) return found;
  const [en, de] = what;
  return wanted
    ? conflict(
        'missing',
        `The replacement device has no ${en} "${wanted.name.en}".`,
        `Das Ersatzgerät hat ${de} „${wanted.name.de}“.`,
      )
    : conflict('missing', `The device has no ${en} "${key}".`, `Das Gerät hat ${de} „${key}“.`);
};

const WHAT = {
  states: ['value', 'keinen Wert'],
  actions: ['action', 'keine Aktion'],
  events: ['event', 'kein Ereignis'],
} as const satisfies Record<MatchKind, readonly [string, string]>;

/** What a node names in a part, on both devices, with the match that led to it. */
function pairOf<Kind extends MatchKind>(replacement: Replacement, kind: Kind, partKey: string, key: string) {
  type Entry = DevicePart[Kind][number];
  const part = sourcePart(replacement, partKey);
  const source = find(part[kind] as readonly Entry[], key, WHAT[kind]);
  const match = matchOf(replacement.matches?.[kind]?.[key], source);
  const other = otherPart(replacement, part, match);
  const target = find(other[kind] as readonly Entry[], match?.key ?? key, WHAT[kind], source);
  return { source, target, match };
}

const values = (options: readonly { value: string }[] | undefined) => (options ?? []).map(({ value }) => value);
const lacks = (offered: readonly string[], wanted: readonly string[]) =>
  wanted.some((value) => !offered.includes(value));

type StateUse = {
  kind: 'changed' | 'read' | 'wait';
  data: Config;
  defined?: MqttDeviceDefinition['states'][number];
  origin?: MqttOrigin;
  target: DeviceDescription;
};
/** Looks at one field of two descriptions; a difference that matters is a conflict. */
type Compare<T, Use> = (source: T, target: T, use: Use) => void;
/** Every field has a rule, so a field the SDK gains does not compile until somebody decided what it means here. */
type Rules<T, Use> = { readonly [Field in keyof Required<T>]: Compare<T, Use> };

function compare<T, Use>(rules: Rules<T, Use>, source: T, target: T, use: Use): void {
  for (const rule of Object.values(rules) as Compare<T, Use>[]) rule(source, target, use);
}

/** For fields that change nothing about what a flow does. */
const irrelevant = () => undefined;

const stateDiffers = (target: DeviceState, en: string, de: string) =>
  conflict(
    'state_differs',
    `"${target.name.en}" of the replacement device ${en}.`,
    `„${target.name.de}“ des Ersatzgeräts ${de}.`,
  );

/** Equal names of an MQTT device say nothing, and this one does not say what its messages are. */
const incomparable = () =>
  conflict(
    'message_unclear',
    'The replacement device does not say what its messages mean, so nobody can compare them. Change this step by hand.',
    'Das Ersatzgerät sagt nicht, was seine Nachrichten bedeuten, daher lassen sie sich nicht vergleichen. Ändern Sie diesen Schritt von Hand.',
  );

const unitDiffers = ({ name }: { name: DeviceText }) =>
  conflict(
    'unit_differs',
    `"${name.en}" of the replacement device has another unit.`,
    `„${name.de}“ des Ersatzgeräts hat eine andere Einheit.`,
  );

const STATE_RULES: Rules<DeviceState, StateUse> = {
  // The target was found by it.
  key: irrelevant,
  name: irrelevant,
  type: (source, target) => {
    if (source.type !== target.type) stateDiffers(target, 'has another kind of value', 'hat eine andere Art von Wert');
  },
  unit: (source, target) => {
    if ((source.unit ?? null) !== (target.unit ?? null)) unitDiffers(target);
  },
  mqtt: (_source, target, { kind, defined, origin, target: device }) => {
    if (!defined) return;
    if (!origin) return incomparable();
    sameValue(defined, target, origin);
    if (kind !== 'changed') sameLifetime(defined, device, origin.definition);
  },
  // With a unit the values mean the same whatever the range. Without one, the range is the scale.
  min: (source, target) => sameScale(source, target, 'min'),
  max: (source, target) => sameScale(source, target, 'max'),
  options: (source, target) => {
    if (source.type === 'enum' && lacks(values(target.options), values(source.options)))
      stateDiffers(target, 'does not know all values', 'kennt nicht alle Werte');
  },
  // Only a step that starts on a change leaves out a counter that drops.
  cumulative: (source, target, { kind }) => {
    if (kind === 'changed' && (source.cumulative ?? false) !== (target.cumulative ?? false))
      stateDiffers(target, 'does not count the same way', 'zählt nicht auf dieselbe Weise');
  },
  readable: (source, target, { kind, data }) => {
    if (kind === 'read' && data.readFrom !== 'last' && source.readable && !target.readable)
      conflict(
        'not_readable',
        `The replacement device cannot be asked for "${target.name.en}" right away.`,
        `Das Ersatzgerät lässt sich nicht direkt nach „${target.name.de}“ fragen.`,
      );
  },
};

function sameScale(source: DeviceState, target: DeviceState, end: 'min' | 'max'): void {
  if (source.unit || source[end] === undefined || target[end] === undefined) return;
  if (source[end] !== target[end]) stateDiffers(target, 'has another range', 'hat einen anderen Wertebereich');
}

/** Whether every value the old argument allows is allowed by the new one. */
const covers = (source: { min?: number; max?: number }, target: { min?: number; max?: number }): boolean =>
  (target.min === undefined || (source.min !== undefined && source.min >= target.min)) &&
  (target.max === undefined || (source.max !== undefined && source.max <= target.max));

const argumentDiffers = (target: DeviceArgument) =>
  conflict(
    'argument_differs',
    `"${target.name.en}" means something else on the replacement device.`,
    `„${target.name.de}“ bedeutet beim Ersatzgerät etwas anderes.`,
  );

function sameArgument(source: DeviceArgument, target: DeviceArgument, value: unknown): void {
  const differs = () => argumentDiffers(target);
  if (source.type !== target.type) differs();
  if (source.type === 'number' && target.type === 'number' && (source.unit ?? null) !== (target.unit ?? null))
    unitDiffers(target);
  // A value that a template makes is only known when the flow runs: then everything the old one took must fit.
  if (isTemplate(value)) {
    if (source.type === 'number' || source.type === 'duration') {
      if (!covers(source, target as { min?: number; max?: number }))
        conflict(
          'argument_differs',
          `"${target.name.en}" comes from the run, and the replacement device takes fewer values. Set the lowest and highest value on the replaced device, or change this step by hand.`,
          `„${target.name.de}“ kommt aus dem Lauf, und das Ersatzgerät nimmt weniger Werte. Setzen Sie beim ersetzten Gerät den kleinsten und größten Wert, oder ändern Sie diesen Schritt von Hand.`,
        );
    }
    if (source.type === 'choice' && target.type === 'choice' && lacks(values(target.options), values(source.options)))
      differs();
    return;
  }
  try {
    if (argumentValue(target, value) !== argumentValue(source, value)) differs();
  } catch {
    differs();
  }
}

function sameArguments(source: DeviceAction, target: DeviceAction, data: Config): void {
  const given = ({ key }: DeviceArgument) => data[`${ARGUMENT_PREFIX}${key}`];
  for (const argument of target.arguments ?? []) {
    if (argument.required && isMissing(argument, given(argument)) && valueWhenEmpty(argument) === undefined)
      conflict(
        'argument_required',
        `The replacement device also needs "${argument.name.en}".`,
        `Das Ersatzgerät braucht zusätzlich „${argument.name.de}“.`,
      );
  }
  for (const before of source.arguments ?? []) {
    const value = given(before);
    const isEmpty = isMissing(before, value);
    const offered = (target.arguments ?? []).find(({ key }) => key === before.key);
    // Left empty, each device gets what its own provider fills in: nothing on both sides, or the same.
    if (isEmpty && valueWhenEmpty(before) === (offered && valueWhenEmpty(offered))) continue;
    const after = find(target.arguments ?? [], before.key, ['setting', 'keine Einstellung'], before);
    if (isEmpty) argumentDiffers(after);
    sameArgument(before, after, value);
  }
}

type ActionUse = {
  settings: Config;
  defined?: MqttDeviceDefinition['actions'][number];
  /** What the arguments are called on the other device. */
  names: Readonly<Record<string, string>>;
  origin?: MqttOrigin;
};

const ACTION_RULES: Rules<DeviceAction, ActionUse> = {
  key: irrelevant,
  mqtt: (_source, target, { defined, names, origin }) => {
    if (!defined) return;
    if (!origin) return incomparable();
    sameRequest(defined, target, names, origin);
  },
  name: irrelevant,
  arguments: (source, target, { settings }) => sameArguments(source, target, settings),
  // Only the last resort: how long an answer may take belongs to the device.
  timeoutSeconds: irrelevant,
  // Without a confirmation, "sent" counts as done: a failure the flow reacts to now would never happen.
  confirms: (source, target) => {
    if (source.confirms && !target.confirms)
      conflict(
        'action_unconfirmed',
        `The replacement device cannot confirm "${target.name.en}".`,
        `Das Ersatzgerät kann „${target.name.de}“ nicht bestätigen.`,
      );
  },
  // Asked on the device page only, never in a flow.
  guard: irrelevant,
  // Each device is restored by its own actions, and nothing is remembered of the new one until a flow switches it.
  sets: irrelevant,
};

type EventUse = {
  kind: 'event' | 'wait';
  data: Config;
  defined?: MqttDeviceDefinition['events'][number];
  /** What a person says the event is one kind of. */
  chosen?: Record<string, string>;
  origin?: MqttOrigin;
};

const EVENT_RULES: Rules<DeviceEvent, EventUse> = {
  key: irrelevant,
  name: irrelevant,
  filters: (source, target, { data, defined, chosen, origin }) => {
    if (defined && !origin) incomparable();
    if (defined && origin) sameMessage(defined, target, chosen ?? {}, origin);
    for (const filter of source.filters ?? []) {
      const value = data[`${FILTER_PREFIX}${filter.key}`];
      if (value === undefined || value === null || value === '') continue;
      const other = find(target.filters ?? [], filter.key, ['filter', 'keinen Filter'], filter);
      if (other.type !== filter.type || (other.type === 'choice' && !values(other.options).includes(String(value))))
        conflict(
          'filter_differs',
          `The replacement device does not report "${String(value)}" for "${target.name.en}".`,
          `Das Ersatzgerät meldet „${String(value)}“ nicht bei „${target.name.de}“.`,
        );
    }
  },
  recoversMissed: (source, target, { kind, data }) => {
    if (kind === 'event' && data.includeMissed === true && source.recoversMissed && !target.recoversMissed)
      conflict(
        'missed_events',
        `The replacement device cannot report "${target.name.en}" later when it was missed.`,
        `Das Ersatzgerät kann „${target.name.de}“ nicht nachmelden, wenn das Ereignis verpasst wurde.`,
      );
  },
};

const stateKeyOf = (data: Config): string => (typeof data.state === 'string' ? data.state : '');

/** Only devices administrators define can leave a lost connection to the MQTT server out. */
function convertHealth(replacement: Replacement, data: Config, next: Record<string, unknown>) {
  const { from, to } = replacement;
  if (from.definition) sameHealth(from.definition, to.description, data);
  const isLost =
    data.ignoreConnectionLoss === true &&
    isCustomDeviceProvider(from.device.provider) &&
    !isCustomDeviceProvider(to.device.provider);
  if (!isLost) return next;
  if (!replacement.dropIgnoreConnectionLoss)
    conflict(
      'connection_loss',
      'The flow ignores a lost connection to the MQTT server, and the replacement device has no such setting. Open the flow, switch the setting off in this step, then check again.',
      'Der Flow ignoriert einen Verbindungsverlust zum MQTT-Server, und das Ersatzgerät hat diese Einstellung nicht. Öffnen Sie den Flow, schalten Sie die Einstellung in diesem Schritt aus und prüfen Sie erneut.',
    );
  delete next.ignoreConnectionLoss;
  return next;
}

/** The settings of an action under the names they have on the other device. */
function renamedArguments(data: Config, names: Readonly<Record<string, string>>): Record<string, unknown> {
  const next: Record<string, unknown> = { ...data };
  for (const from of Object.keys(names)) delete next[`${ARGUMENT_PREFIX}${from}`];
  for (const [from, to] of Object.entries(names)) {
    const value = data[`${ARGUMENT_PREFIX}${from}`];
    if (value !== undefined) next[`${ARGUMENT_PREFIX}${to}`] = value;
  }
  return next;
}

function convertControl(data: Config, next: Record<string, unknown>, replacement: Replacement) {
  const { from, to } = replacement;
  const action = actionKeyOf(data);
  const chosen = partKeysOf(data);
  // A node without an action switches nothing yet, but its parts have to exist.
  if (!action) for (const key of chosen) otherPart(replacement, sourcePart(replacement, key));
  const given = action ? (replacement.matches?.actions?.[action] ?? undefined) : undefined;
  const names = given?.arguments ?? {};
  const settings = renamedArguments(next, names);
  for (const key of action ? chosen : []) {
    const { source, target } = pairOf(replacement, 'actions', key, action as string);
    const before = source.arguments?.map((argument) => ({ ...argument, key: names[argument.key] ?? argument.key }));
    const keys = before?.map((argument) => argument.key) ?? [];
    const twice = before?.find((argument, index) => keys.indexOf(argument.key) !== index);
    if (twice) argumentDiffers(twice);
    const defined = from.definition?.actions.find((one) => one.key === action);
    const origin = originOf(from.definition, to.description);
    compare(ACTION_RULES, { ...source, arguments: before }, target, { settings, defined, names, origin });
  }
  if (given) settings.action = given.key;
  if (chosen.length) settings.parts = partsOf(replacement, chosen, given);
  return settings;
}

/** The parts under their keys on the other device. Two that became one would no longer be switched both. */
function partsOf(replacement: Replacement, chosen: readonly string[], match?: KeyMatch): string[] {
  const parts = [...new Set(chosen.map((key) => targetPartOf(replacement, key, match)))];
  if (parts.length < new Set(chosen).size)
    conflict(
      'parts_merged',
      'Several parts of the device would become the same part of the replacement device.',
      'Mehrere Teile des Geräts würden zum selben Teil des Ersatzgeräts.',
    );
  return parts;
}

type PartNodeKind = 'changed' | 'read' | 'wait' | 'event';

function matchedEvent(kind: PartNodeKind, data: Config, replacement: Replacement, part: string, key: string) {
  const { source, target, match } = pairOf(replacement, 'events', part, key);
  const defined = replacement.from.definition?.events.find((one) => one.key === key);
  const origin = originOf(replacement.from.definition, replacement.to.description);
  const use = { kind: kind as EventUse['kind'], data, defined, chosen: match?.filters, origin };
  compare(EVENT_RULES, source, target, use);
  return match;
}

function matchedState(
  kind: PartNodeKind,
  data: Config,
  replacement: Replacement,
  part: string,
  key: string,
  next: Record<string, unknown>,
) {
  const { source, target, match } = pairOf(replacement, 'states', part, key);
  const defined = replacement.from.definition?.states.find((one) => one.key === key);
  const { definition } = replacement.from;
  const { description } = replacement.to;
  const use = { data, defined, origin: originOf(definition, description), target: description };
  compare(STATE_RULES, source, target, { ...use, kind: kind as StateUse['kind'] });
  // It read what was last reported, and asking the other device now could fail.
  if (kind === 'read' && !source.readable && target.readable) next.readFrom = 'last';
  return match;
}

/** A node that names one part: it waits for, reads or starts on a value or an event. */
function convertPart(kind: PartNodeKind, data: Config, next: Record<string, unknown>, replacement: Replacement) {
  const part = partKeyOf(data);
  if (!part) return next;
  const isEvent = kind === 'event' || (kind === 'wait' && waitForOf(data) === 'event');
  const key = isEvent ? eventKeyOf(data) : stateKeyOf(data);
  if (!key) otherPart(replacement, sourcePart(replacement, part));
  const match = key ? (isEvent ? matchedEvent : matchedState)(kind, data, replacement, part, key, next) : undefined;
  next.part = targetPartOf(replacement, part, match);
  if (!match) return next;
  next[isEvent ? 'event' : 'state'] = match.key;
  // Such as: the message "double" of an MQTT device is one kind of the event of the other one.
  for (const [filter, value] of Object.entries(match.filters ?? {})) next[`${FILTER_PREFIX}${filter}`] = value;
  return next;
}

/** The data of a node for the other device. */
function converted(type: string, data: Config, replacement: Replacement): Record<string, unknown> {
  const { from, to } = replacement;
  if (type === HEALTH_SET_NODE)
    return { ...data, identifier: healthIdentifierOf(to.device.provider, to.device.deviceId) };
  const kind = deviceNodeKindOf(type);
  if (!kind) return { ...data };
  let next: Record<string, unknown> = { ...data, provider: to.device.provider, deviceId: to.device.deviceId };
  if (kind === 'control') next = convertControl(data, next, replacement);
  else if (kind === 'health') next = convertHealth(replacement, data, next);
  else next = convertPart(kind, data, next, replacement);
  // What the old node had wrong already stays the same; only what the other device adds counts.
  const before = settingErrors(kind, data, from.description).map(({ field }) => field);
  const added = settingErrors(kind, next, to.description).find(({ field }) => !before.includes(field));
  if (added) conflict('invalid', added.message, added.translations.de);
  return next;
}

export function convertNode(node: { type: string; data: Config }, replacement: Replacement): ConvertedNode {
  try {
    return { data: converted(node.type, node.data, replacement) };
  } catch (error) {
    if (error instanceof ConflictError) return { conflict: error.conflict };
    throw error;
  }
}
