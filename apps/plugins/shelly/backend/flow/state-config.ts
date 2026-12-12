// The saved settings of the state changed and read state nodes, read into what they mean (ATT-1566). Anything of the wrong
// shape is null: the editor then asks for it, and a running node refuses it. Names and values follow the Matter nodes.
import { isPartKind, valueDefinition, type ComponentRef, type ValueDefinition } from '../state/values';
import type { StartRule } from './condition';
import { deviceIdOf } from './selection';

export type Config = Readonly<Record<string, unknown>>;
export type StartWhen = 'any' | 'becomes' | 'above' | 'below';

export interface Target {
  deviceId: number;
  component: ComponentRef;
  value: ValueDefinition;
}

export const kindOf = ({ component }: Config): string | null => {
  const kind = (component as Partial<ComponentRef> | null | undefined)?.kind;
  return isPartKind(kind) ? kind : null;
};

export const partIdOf = ({ component }: Config): number | null => {
  const id = (component as Partial<ComponentRef> | null | undefined)?.id;
  return typeof id === 'number' && Number.isSafeInteger(id) && id >= 0 ? id : null;
};

export function componentOf(config: Config): ComponentRef | null {
  const [kind, id] = [kindOf(config), partIdOf(config)];
  return kind !== null && id !== null ? { kind, id } : null;
}

/** The device, part and value of a node, or null while one is missing. */
export function targetOf(config: Config): Target | null {
  const deviceId = deviceIdOf(config);
  const component = componentOf(config);
  const value = valueDefinition(config.value);
  return deviceId !== null && component && value ? { deviceId, component, value } : null;
}

export const numberOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/** An optional number of at least 0; null when it is given but not that. */
export function optionalAmount(value: unknown): number | null {
  if (value === undefined || value === null || value === '') return 0;
  const amount = numberOf(value);
  return amount !== null && amount >= 0 ? amount : null;
}

/** The saved choice of an on/off value as the value itself. */
export const choiceOf = (choice: unknown): boolean | null =>
  choice === 'true' ? true : choice === 'false' ? false : null;

/** The ways a value of this type can start a flow, the default first. */
export const startChoices = ({ type }: ValueDefinition): StartWhen[] =>
  type === 'number' ? ['any', 'above', 'below'] : ['any', 'becomes'];

export function startWhenOf(config: Config, value: ValueDefinition): StartWhen | null {
  const when = config.startWhen ?? 'any';
  return startChoices(value).find((choice) => choice === when) ?? null;
}

export function startRuleOf(config: Config, value: ValueDefinition): StartRule | null {
  const when = startWhenOf(config, value);
  if (when === 'any') {
    const minimumChange = value.type === 'number' ? optionalAmount(config.minimumChange) : 0;
    return minimumChange === null ? null : { kind: 'any', minimumChange };
  }
  if (when === 'becomes') {
    const equals = choiceOf(config.equals);
    return equals === null ? null : { kind: 'becomes', equals };
  }
  const [limit, hysteresis] = [numberOf(config.limit), optionalAmount(config.hysteresis)];
  return when === null || limit === null || hysteresis === null ? null : { kind: when, limit, hysteresis };
}
