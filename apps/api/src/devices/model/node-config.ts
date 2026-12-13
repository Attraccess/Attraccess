// The saved settings of the device nodes, read into what they mean. Anything of the wrong shape is null: the editor then
// asks for it, and a running node refuses it. Which settings fit depends on the state or event as its provider
// describes it.
import type {
  DeviceEvent,
  DeviceEventFilter,
  DeviceHealthState,
  DeviceState,
  DeviceStateRef,
  DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { StartRule, WaitCondition } from './condition';

export type Config = Readonly<Record<string, unknown>>;

export type StartWhen = 'any' | 'becomes' | 'above' | 'below';
export type ConditionKind = WaitCondition['kind'];
export const ARGUMENT_PREFIX = 'arg_';
export const FILTER_PREFIX = 'filter_';
/** The longest time a timer can hold, about 24 days. */
export const WAIT_SECONDS = { min: 1, max: 2_147_483, default: 30 } as const;
/** The states a health node can start on: `unknown` is never one. */
export const HEALTH_CHOICES = ['reachable', 'sleeping', 'stale', 'unreachable', 'faulted'] as const;
export type HealthChoice = (typeof HEALTH_CHOICES)[number];

export const DEFAULT_LABEL = 'device';
/** A name that `{{name.value}}` finds and that an If path can hold. */
const LABEL = /^[A-Za-z_][A-Za-z0-9_-]{0,63}$/;
/** What the flow engine puts into every node's data, and names that mean something else in a template. */
const RESERVED_LABELS = new Set([
  'resource',
  'variables',
  'flowError',
  'this',
  'true',
  'false',
  'null',
  'undefined',
  '__proto__',
  'constructor',
  'prototype',
]);

export function labelOf(config: Config): string | null {
  const label = config.label ?? DEFAULT_LABEL;
  return typeof label === 'string' && LABEL.test(label) && !RESERVED_LABELS.has(label) ? label : null;
}

const textOf = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

export type DeviceRef = { provider: string; deviceId: string };

export function deviceRefOf(config: Config): DeviceRef | null {
  const [provider, deviceId] = [textOf(config.provider), textOf(config.deviceId)];
  return provider && deviceId ? { provider, deviceId } : null;
}

export const partKeyOf = (config: Config): string | null => textOf(config.part);

export function partKeysOf(config: Config): string[] {
  if (!Array.isArray(config.parts)) return [];
  return [...new Set(config.parts.filter((part): part is string => typeof part === 'string' && part !== ''))];
}

export function stateRefOf(config: Config): DeviceStateRef | null {
  const [part, state] = [partKeyOf(config), textOf(config.state)];
  return part && state ? { part, state } : null;
}

export const eventKeyOf = (config: Config): string | null => textOf(config.event);
export const actionKeyOf = (config: Config): string | null => textOf(config.action);

export const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** An optional number of at least 0; null when it is given but not that. */
export const optionalAmount = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return 0;
  const amount = numberOf(value);
  return amount !== null && amount >= 0 ? amount : null;
};

/** The saved choice of a boolean, enum or text state as the value itself. */
export function choiceOf(state: DeviceState, choice: unknown): DeviceValue | null {
  if (typeof choice !== 'string' || choice === '') return null;
  if (state.type === 'text') return choice;
  if (state.type === 'boolean') return choice === 'true' ? true : choice === 'false' ? false : null;
  return state.type === 'enum' && (state.options ?? []).some(({ value }) => value === choice) ? choice : null;
}

/** The ways a state of this type can start a flow, the default first. */
export function startChoices({ type }: DeviceState): StartWhen[] {
  if (type === 'number') return ['any', 'above', 'below'];
  return type === 'datetime' ? ['any'] : ['any', 'becomes'];
}

export function startWhenOf(config: Config, state: DeviceState): StartWhen | null {
  const when = config.startWhen ?? 'any';
  return startChoices(state).find((choice) => choice === when) ?? null;
}

export function startRuleOf(config: Config, state: DeviceState): StartRule | null {
  const when = startWhenOf(config, state);
  if (when === 'any') {
    const minimumChange = state.type === 'number' ? optionalAmount(config.minimumChange) : 0;
    return minimumChange === null ? null : { kind: 'any', minimumChange, cumulative: state.cumulative === true };
  }
  if (when === 'becomes') {
    const equals = choiceOf(state, config.equals);
    return equals === null ? null : { kind: 'becomes', equals };
  }
  const [limit, hysteresis] = [numberOf(config.limit), optionalAmount(config.hysteresis)];
  return when === null || limit === null || hysteresis === null ? null : { kind: when, limit, hysteresis };
}

/** A date has nothing to wait for. */
export const conditionChoices = ({ type }: DeviceState): ConditionKind[] =>
  type === 'number' ? ['above', 'below', 'equals'] : type === 'datetime' ? [] : ['equals'];

export function conditionKindOf(config: Config, state: DeviceState): ConditionKind | null {
  const choices = conditionChoices(state);
  const kind = config.condition ?? choices[0];
  return choices.find((choice) => choice === kind) ?? null;
}

export function waitConditionOf(config: Config, state: DeviceState): WaitCondition | null {
  const kind = conditionKindOf(config, state);
  if (kind === null) return null;
  if (state.type !== 'number') {
    const equals = choiceOf(state, config.equals);
    return equals === null ? null : { kind: 'equals', equals };
  }
  const limit = numberOf(config.limit);
  if (limit === null) return null;
  return kind === 'equals' ? { kind, equals: limit } : { kind, limit };
}

export type WaitFor = 'state' | 'event';
export const waitForOf = (config: Config): WaitFor | null =>
  config.waitFor === undefined || config.waitFor === 'state' ? 'state' : config.waitFor === 'event' ? 'event' : null;

/** What a timeout does: its own output, or the node's failure behaviour. */
export const timeoutIsFailure = (config: Config): boolean => config.onTimeout === 'failure';

export function waitSecondsOf(config: Config): number | null {
  const seconds = config.timeout === undefined ? WAIT_SECONDS.default : numberOf(config.timeout);
  return seconds !== null && seconds >= WAIT_SECONDS.min && seconds <= WAIT_SECONDS.max ? seconds : null;
}

/** One filter of an event: undefined for any value, null when it is none the filter allows. */
export function filterValueOf(config: Config, filter: DeviceEventFilter): DeviceValue | null | undefined {
  const value = config[`${FILTER_PREFIX}${filter.key}`];
  if (value === undefined || value === null || value === '') return undefined;
  if (filter.type === 'number') return numberOf(value);
  if (typeof value !== 'string') return null;
  return filter.type === 'text' || (filter.options ?? []).some((option) => option.value === value) ? value : null;
}

/** Whether an event's data passes every filter of the node. An invalid filter lets nothing through. */
export function passesFilters(config: Config, event: DeviceEvent, data: Readonly<Record<string, unknown>>): boolean {
  return (event.filters ?? []).every((filter) => {
    const wanted = filterValueOf(config, filter);
    return wanted === undefined || (wanted !== null && data[filter.key] === wanted);
  });
}

export type HealthRule = { states: ReadonlySet<DeviceHealthState> | null };

/** The health states a node starts on (`states: null`: any change), or null when none is chosen. */
export function healthRuleOf(config: Config): HealthRule | null {
  const when = config.startWhen ?? 'any';
  if (when === 'any') return { states: null };
  if (when !== 'becomes' || !Array.isArray(config.states) || config.states.length === 0) return null;
  const states = config.states.filter((state): state is HealthChoice => HEALTH_CHOICES.includes(state as HealthChoice));
  return states.length === config.states.length ? { states: new Set(states) } : null;
}

/** Whether a read asks the device itself rather than taking what is known. */
export const asksDevice = (config: Config, state: DeviceState): boolean =>
  state.readable === true && config.readFrom !== 'last';
