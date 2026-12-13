// What is wrong with the settings of a device node. Without a description of the device (its provider cannot be asked
// now) only what can be said without it is checked, so a saved choice stands.
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DevicePart,
  DeviceState,
} from '@attraccess/plugins-backend-sdk';
import { GONE } from '../errors';
import { argumentValue, InvalidArgumentError, isTemplate } from '../model/arguments';
import { partOf } from '../model/device-model';
import {
  actionKeyOf,
  ARGUMENT_PREFIX,
  choiceOf,
  conditionKindOf,
  deviceRefOf,
  eventKeyOf,
  FILTER_PREFIX,
  filterValueOf,
  healthRuleOf,
  labelOf,
  numberOf,
  optionalAmount,
  partKeyOf,
  partKeysOf,
  startWhenOf,
  waitForOf,
  waitSecondsOf,
  type Config,
} from '../model/node-config';
import type { DeviceNodeKind } from './device-node-kind';

export type FieldError = { field: string; message: string };

const FAILURE_BEHAVIORS: readonly unknown[] = [undefined, 'fail-flow', 'failure-output', 'log-and-continue'];
const CHOICE_MISSING = { field: 'equals', message: 'Select a value.' };
const LIMIT_MISSING = { field: 'limit', message: 'Enter a number.' };

const amountError = (config: Config, field: string): FieldError[] =>
  optionalAmount(config[field]) === null ? [{ field, message: 'Enter a number of 0 or more.' }] : [];

function startErrors(config: Config, state: DeviceState): FieldError[] {
  const when = startWhenOf(config, state);
  if (when === null) return [{ field: 'startWhen', message: 'Select what starts the flow.' }];
  if (when === 'any') return state.type === 'number' ? amountError(config, 'minimumChange') : [];
  if (when === 'becomes') return choiceOf(state, config.equals) === null ? [CHOICE_MISSING] : [];
  return [...(numberOf(config.limit) === null ? [LIMIT_MISSING] : []), ...amountError(config, 'hysteresis')];
}

function conditionErrors(config: Config, state: DeviceState): FieldError[] {
  if (conditionKindOf(config, state) === null) return [{ field: 'condition', message: 'Select a condition.' }];
  if (state.type === 'number') return numberOf(config.limit) === null ? [LIMIT_MISSING] : [];
  return choiceOf(state, config.equals) === null ? [CHOICE_MISSING] : [];
}

function argumentErrors(config: Config, action: DeviceAction): FieldError[] {
  return (action.arguments ?? []).flatMap((argument) => {
    const field = `${ARGUMENT_PREFIX}${argument.key}`;
    const value = config[field];
    if (isTemplate(value)) return [];
    if (value === undefined || value === null || (value === '' && argument.type !== 'text')) {
      const missing = argument.required && argument.default === undefined;
      return missing ? [{ field, message: `Enter "${argument.name.en}".` }] : [];
    }
    try {
      argumentValue(argument, value);
      return [];
    } catch (error) {
      if (error instanceof InvalidArgumentError) return [{ field, message: error.message }];
      throw error;
    }
  });
}

const filterErrors = (config: Config, event: DeviceEvent): FieldError[] =>
  (event.filters ?? [])
    .filter((filter) => filterValueOf(config, filter) === null)
    .map((filter) => ({ field: `${FILTER_PREFIX}${filter.key}`, message: 'This value cannot be used here.' }));

function stateErrors(kind: DeviceNodeKind, config: Config, part: DevicePart | null): FieldError[] {
  const key = typeof config.state === 'string' && config.state !== '' ? config.state : null;
  if (!key) return [{ field: 'state', message: 'Select a state.' }];
  if (!part) return [];
  const state = part.states.find((candidate) => candidate.key === key);
  if (!state) return [{ field: 'state', message: GONE.state }];
  if (kind === 'changed') return startErrors(config, state);
  if (kind === 'wait') return conditionErrors(config, state);
  return config.readFrom === undefined || config.readFrom === 'device' || config.readFrom === 'last'
    ? []
    : [{ field: 'readFrom', message: 'Select where to read the value from.' }];
}

function eventErrors(config: Config, part: DevicePart | null): FieldError[] {
  const key = eventKeyOf(config);
  if (!key) return [{ field: 'event', message: 'Select an event.' }];
  if (!part) return [];
  const event = part.events.find((candidate) => candidate.key === key);
  return event ? filterErrors(config, event) : [{ field: 'event', message: GONE.event }];
}

function controlErrors(config: Config, description: DeviceDescription | null): FieldError[] {
  const [parts, key] = [partKeysOf(config), actionKeyOf(config)];
  const errors: FieldError[] = parts.length > 0 ? [] : [{ field: 'parts', message: 'Select at least one part.' }];
  if (!key) return [...errors, { field: 'action', message: 'Select an action.' }];
  if (!description) return errors;
  const found = new Map<string, FieldError>();
  for (const partKey of parts) {
    const part = partOf(description, partKey);
    const action = part?.actions.find((candidate) => candidate.key === key);
    const problems = !part
      ? [{ field: 'parts', message: `${GONE.part} (${partKey})` }]
      : !action
        ? [{ field: 'action', message: `"${part.name.en}" does not offer this action.` }]
        : argumentErrors(config, action);
    // Every part takes the same arguments: the same problem is said once.
    for (const problem of problems) found.set(`${problem.field}|${problem.message}`, problem);
  }
  return [...errors, ...found.values()];
}

function healthErrors(config: Config): FieldError[] {
  if (healthRuleOf(config)) return [];
  return config.startWhen === 'becomes'
    ? [{ field: 'states', message: 'Select at least one state.' }]
    : [{ field: 'startWhen', message: 'Select what starts the flow.' }];
}

function partErrors(kind: DeviceNodeKind, config: Config, description: DeviceDescription | null): FieldError[] {
  const key = partKeyOf(config);
  const part = key ? partOf(description, key) : null;
  const errors: FieldError[] = !key
    ? [{ field: 'part', message: 'Select a part.' }]
    : description && !part
      ? [{ field: 'part', message: GONE.part }]
      : [];
  const waitFor = kind === 'wait' ? waitForOf(config) : null;
  if (kind === 'wait' && waitFor === null)
    return [...errors, { field: 'waitFor', message: 'Select what to wait for.' }];
  const forEvent = kind === 'event' || waitFor === 'event';
  return [...errors, ...(forEvent ? eventErrors(config, part) : stateErrors(kind, config, part))];
}

/** `description`: undefined when nobody can describe the device now, null when it no longer exists. */
export function settingErrors(
  kind: DeviceNodeKind,
  config: Config,
  description: DeviceDescription | null | undefined,
): FieldError[] {
  const errors: FieldError[] = [];
  if (!deviceRefOf(config)) errors.push({ field: 'deviceId', message: 'Select a device.' });
  else if (description === null) errors.push({ field: 'deviceId', message: GONE.device });
  const known = description ?? null;
  if (kind === 'health') errors.push(...healthErrors(config));
  else if (kind === 'control') errors.push(...controlErrors(config, known));
  else errors.push(...partErrors(kind, config, known));
  if (kind === 'changed') errors.push(...amountError(config, 'minimumInterval'));
  if (kind === 'wait') {
    if (waitSecondsOf(config) === null)
      errors.push({ field: 'timeout', message: 'Enter a time of at least 1 second.' });
    if (![undefined, 'output', 'failure'].includes(config.onTimeout as string | undefined)) {
      errors.push({ field: 'onTimeout', message: 'Select what happens when the time is over.' });
    }
  }
  if (['read', 'wait', 'control'].includes(kind) && !FAILURE_BEHAVIORS.includes(config.failureBehavior)) {
    errors.push({ field: 'failureBehavior', message: 'Select what happens on a failure.' });
  }
  if (labelOf(config) === null) {
    errors.push({
      field: 'label',
      message:
        'Use letters, digits, "-" and "_", starting with a letter. "resource", "variables" and "flowError" are taken.',
    });
  }
  return errors;
}
