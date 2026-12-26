// What a saved node that names one device looks like for another one that does the same. Nothing is guessed: whatever
// could mean something else on the other device is a conflict, and the flow stays as it is.
import { healthIdentifierOf, isCustomDeviceProvider, ResourceFlowNodeType } from '@attraccess/application-models';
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

import type { KeyMatch, Matches } from './matches';

const HEALTH_SET_NODE: string = ResourceFlowNodeType.OUTPUT_RESOURCE_HEALTH_SET;

export interface Replacement {
  from: { device: DeviceRef; description: DeviceDescription };
  to: { device: DeviceRef; description: DeviceDescription };
  /** Part keys of `from` to those of `to`; a part not listed keeps its key. */
  parts: Readonly<Record<string, string>>;
  /** For what is called differently on `to`: matched by a person. A match makes nothing mean the same. */
  matches?: Matches;
  /** A person accepts that a step that ignored a lost connection to the MQTT server does not any more. */
  dropIgnoreConnectionLoss?: boolean;
}

export type NodeConflict = { code: string; text: DeviceText };
export type ConvertedNode = { data: Record<string, unknown> } | { conflict: NodeConflict };

class Conflict {
  constructor(
    readonly code: string,
    readonly text: DeviceText,
  ) {}
}

const conflict = (code: string, en: string, de: string): never => {
  throw new Conflict(code, { en, de });
};

/** Whether a saved node names the replaced device, as a device node or as the health entry of the simple mode. */
export function namesDevice(
  { type, data }: { type: string; data: Config },
  { provider, deviceId }: DeviceRef,
): boolean {
  if (type === HEALTH_SET_NODE) return data.identifier === healthIdentifierOf(provider, deviceId);
  return deviceNodeKindOf(type) !== null && data.provider === provider && data.deviceId === deviceId;
}

interface Pair {
  source: DevicePart;
  target: DevicePart;
}

const targetPartOf = ({ parts }: Replacement, key: string, match?: KeyMatch): string =>
  match?.part ?? parts[key] ?? key;

function partPair(replacement: Replacement, key: string, match?: KeyMatch): Pair {
  const source = partOf(replacement.from.description, key);
  const target = partOf(replacement.to.description, targetPartOf(replacement, key, match));
  if (!source)
    return conflict('part_unknown', `The device has no part "${key}".`, `Das Gerät hat keinen Teil „${key}“.`);
  return target
    ? { source, target }
    : conflict(
        'part_missing',
        `The replacement device has nothing like "${source.name.en}".`,
        `Das Ersatzgerät hat nichts wie „${source.name.de}“.`,
      );
}

/** `wanted` is what the replaced device calls it, when the replacement device is searched: people know it by name. */
const find = <T extends { key: string; name: DeviceText }>(
  list: readonly T[],
  key: string,
  what: [en: string, de: string],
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

const values = (options: readonly { value: string }[] | undefined) => (options ?? []).map(({ value }) => value);
const lacks = (offered: readonly string[], wanted: readonly string[]) =>
  wanted.some((value) => !offered.includes(value));

type StateUse = { kind: 'changed' | 'read' | 'wait'; data: Config };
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

const STATE_RULES: Rules<DeviceState, StateUse> = {
  // The target was found by it.
  key: irrelevant,
  name: irrelevant,
  type: (source, target) => {
    if (source.type !== target.type) stateDiffers(target, 'has another kind of value', 'hat eine andere Art von Wert');
  },
  unit: (source, target) => {
    if ((source.unit ?? null) !== (target.unit ?? null))
      stateDiffers(target, 'has another unit', 'hat eine andere Einheit');
  },
  // With a unit the values mean the same whatever the range. Without one, the range is the scale.
  min: (source, target) => sameScale(source, target, 'min'),
  max: (source, target) => sameScale(source, target, 'max'),
  options: (source, target) => {
    if (source.type === 'enum' && lacks(values(target.options), values(source.options)))
      stateDiffers(target, 'does not know all values', 'kennt nicht alle Werte');
  },
  cumulative: (source, target) => {
    if ((source.cumulative ?? false) !== (target.cumulative ?? false))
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
    differs();
  // A value that a template makes is only known when the flow runs: then everything the old one took must fit.
  if (isTemplate(value)) {
    if (source.type === 'number' || source.type === 'duration') {
      if (!covers(source, target as { min?: number; max?: number })) differs();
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

const ACTION_RULES: Rules<DeviceAction, Config> = {
  key: irrelevant,
  name: irrelevant,
  arguments: sameArguments,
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
};

type EventUse = { kind: 'event' | 'wait'; data: Config };

const EVENT_RULES: Rules<DeviceEvent, EventUse> = {
  key: irrelevant,
  name: irrelevant,
  filters: (source, target, { data }) => {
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

function checkEvent(pair: Pair, use: EventUse, match?: KeyMatch): void {
  const key = eventKeyOf(use.data);
  if (!key) return;
  const source = find(pair.source.events, key, ['event', 'kein Ereignis']);
  const target = find(pair.target.events, match?.key ?? key, ['event', 'kein Ereignis'], source);
  compare(EVENT_RULES, source, target, use);
}

const stateKeyOf = (data: Config): string => (typeof data.state === 'string' ? data.state : '');

function checkState(pair: Pair, use: StateUse, match?: KeyMatch): void {
  const key = stateKeyOf(use.data);
  if (!key) return;
  const source = find(pair.source.states, key, ['value', 'keinen Wert']);
  const target = find(pair.target.states, match?.key ?? key, ['value', 'keinen Wert'], source);
  compare(STATE_RULES, source, target, use);
}

/** Only devices administrators define tell a lost connection to the MQTT server from a device that is away. */
function convertHealth(replacement: Replacement, data: Config, next: Record<string, unknown>) {
  const { from, to } = replacement;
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
  const action = actionKeyOf(data);
  const match = action ? replacement.matches?.actions?.[action] : undefined;
  const names = match?.arguments ?? {};
  const settings = renamedArguments(next, names);
  const chosen = partKeysOf(data);
  for (const key of chosen) {
    const pair = partPair(replacement, key, match);
    if (!action) continue;
    const source = find(pair.source.actions, action, ['action', 'keine Aktion']);
    const target = find(pair.target.actions, match?.key ?? action, ['action', 'keine Aktion'], source);
    const before = source.arguments?.map((argument) => ({ ...argument, key: names[argument.key] ?? argument.key }));
    compare(ACTION_RULES, { ...source, arguments: before }, target, settings);
  }
  if (match) settings.action = match.key;
  if (chosen.length) settings.parts = [...new Set(chosen.map((key) => targetPartOf(replacement, key, match)))];
  return settings;
}

/** A node that names one part: it waits for, reads or starts on a value or an event. */
function convertPart(
  kind: 'changed' | 'read' | 'wait' | 'event',
  data: Config,
  next: Record<string, unknown>,
  replacement: Replacement,
) {
  const key = partKeyOf(data);
  if (!key) return next;
  const isEvent = kind === 'event' || (kind === 'wait' && waitForOf(data) === 'event');
  const named = isEvent ? eventKeyOf(data) : stateKeyOf(data);
  const match = named ? replacement.matches?.[isEvent ? 'events' : 'states']?.[named] : undefined;
  const pair = partPair(replacement, key, match);
  next.part = targetPartOf(replacement, key, match);
  if (isEvent) checkEvent(pair, { kind: kind as 'event' | 'wait', data }, match);
  else checkState(pair, { kind: kind as 'changed' | 'read' | 'wait', data }, match);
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
    if (error instanceof Conflict) return { conflict: { code: error.code, text: error.text } };
    throw error;
  }
}
