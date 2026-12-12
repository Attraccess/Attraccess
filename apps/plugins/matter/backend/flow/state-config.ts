// The saved settings of the state, event and health nodes, read into what they mean. Anything of the wrong shape is
// null: the editor then asks for it, and a running node refuses it.
import { lockEventOf, type LockEventDefinition } from '../../shared/profiles';
import type { HealthState } from '../../shared/devices';
import type { StartRule, Value, WaitCondition } from './condition';
import { endpointIdOf, nodeIdOf, parseValueRef, valueRef, type ValueRef } from './offers';

export type Config = Readonly<Record<string, unknown>>;

export type StartWhen = 'any' | 'becomes' | 'above' | 'below';
export type ConditionKind = WaitCondition['kind'];
export const WAIT_SECONDS = { min: 1, max: 24 * 60 * 60, default: 30 } as const;
/** The states a health node can start on: `unknown` is never one. */
export const HEALTH_CHOICES = ['reachable', 'sleeping', 'stale', 'unreachable', 'faulted'] as const;
export type HealthChoice = (typeof HEALTH_CHOICES)[number];

export type Target = { nodeId: string; endpointId: number; ref: string; offered: ValueRef };

export const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** An optional number of at least 0; null when it is given but not that. */
export const optionalAmount = (value: unknown): number | null => {
  if (value === undefined || value === null || value === '') return 0;
  const amount = numberOf(value);
  return amount !== null && amount >= 0 ? amount : null;
};

/** The device, part and value of a state node, or null while one is missing. */
export function targetOf(config: Config): Target | null {
  const nodeId = nodeIdOf(config);
  const endpointId = endpointIdOf(config);
  const offered = parseValueRef(config.value);
  return nodeId && endpointId !== null && offered ? { nodeId, endpointId, ref: valueRef(offered), offered } : null;
}

/** The saved choice of a boolean or enum value as the value itself. */
export function choiceOf({ value }: ValueRef, choice: unknown): Value | null {
  if (typeof choice !== 'string') return null;
  if (value.type === 'boolean') return choice === 'true' ? true : choice === 'false' ? false : null;
  return value.type === 'enum' && choice !== '' && (value.constraints?.enum ?? []).includes(choice) ? choice : null;
}

/** The ways a value of this type can start a flow, the default first. */
export function startChoices({ value }: ValueRef): StartWhen[] {
  if (value.type === 'number') return ['any', 'above', 'below'];
  return value.type === 'boolean' || value.type === 'enum' ? ['any', 'becomes'] : ['any'];
}

export function startWhenOf(config: Config, offered: ValueRef): StartWhen | null {
  const when = config.startWhen ?? 'any';
  return startChoices(offered).find((choice) => choice === when) ?? null;
}

export function startRuleOf(config: Config, offered: ValueRef): StartRule | null {
  const when = startWhenOf(config, offered);
  if (when === 'any') {
    const minimumChange = offered.value.type === 'number' ? optionalAmount(config.minimumChange) : 0;
    return minimumChange === null ? null : { kind: 'any', minimumChange };
  }
  if (when === 'becomes') {
    const equals = choiceOf(offered, config.equals);
    return equals === null ? null : { kind: 'becomes', equals };
  }
  const [limit, hysteresis] = [numberOf(config.limit), optionalAmount(config.hysteresis)];
  return when === null || limit === null || hysteresis === null ? null : { kind: when, limit, hysteresis };
}

export const conditionChoices = ({ value }: ValueRef): ConditionKind[] =>
  value.type === 'number' ? ['above', 'below', 'equals'] : ['equals'];

export function conditionKindOf(config: Config, offered: ValueRef): ConditionKind | null {
  const choices = conditionChoices(offered);
  const kind = config.condition ?? choices[0];
  return choices.find((choice) => choice === kind) ?? null;
}

export function waitConditionOf(config: Config, offered: ValueRef): WaitCondition | null {
  const kind = conditionKindOf(config, offered);
  if (kind === null) return null;
  if (offered.value.type !== 'number') {
    const equals = choiceOf(offered, config.equals);
    return equals === null ? null : { kind: 'equals', equals };
  }
  const limit = numberOf(config.limit);
  if (limit === null) return null;
  return kind === 'equals' ? { kind, equals: limit } : { kind, limit };
}

export function waitSecondsOf(config: Config): number | null {
  const seconds = config.timeout === undefined ? WAIT_SECONDS.default : numberOf(config.timeout);
  return seconds !== null && seconds >= WAIT_SECONDS.min && seconds <= WAIT_SECONDS.max ? seconds : null;
}

export const eventOf = (config: Config): LockEventDefinition | null => lockEventOf(config.event);

/** The optional filter of an event: undefined for any, null when it is not one of the event's choices. */
export function onlyOf(config: Config, event: LockEventDefinition): string | null | undefined {
  const { only } = config;
  if (only === undefined || only === null || only === '' || only === 'any' || !event.filter) return undefined;
  return event.filter.options.find((option) => option === only) ?? null;
}

export type HealthRule = { states: ReadonlySet<HealthState> | null };

/** The health states a node starts on (`states: null`: any change), or null when none is chosen. */
export function healthRuleOf(config: Config): HealthRule | null {
  const when = config.startWhen ?? 'any';
  if (when === 'any') return { states: null };
  if (when !== 'becomes' || !Array.isArray(config.states) || config.states.length === 0) return null;
  const states = config.states.filter((state): state is HealthChoice => HEALTH_CHOICES.includes(state as HealthChoice));
  return states.length === config.states.length ? { states: new Set(states) } : null;
}
