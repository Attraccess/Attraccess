// What is wrong with the settings of a device node. Without a description of the device (its provider cannot be asked
// now) only what can be said without it is checked, so a saved choice stands.
import type {
  DeviceAction,
  DeviceDescription,
  DeviceEvent,
  DevicePart,
  DeviceState,
  DeviceText,
} from '@attraccess/plugins-backend-sdk';
import { GONE_TEXTS } from '../errors';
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

/** `message` is in English, as everywhere in the API. */
export type FieldError = { field: string; message: string; translations: { de: string } };

const problem = (field: string, en: string, de: string): FieldError => ({
  field,
  message: en,
  translations: { de },
});
const problemOf = (field: string, { en, de }: DeviceText): FieldError => problem(field, en, de);

const FAILURE_BEHAVIORS: readonly unknown[] = [undefined, 'fail-flow', 'failure-output', 'log-and-continue'];
const CHOICE_MISSING = problem('equals', 'Select a value.', 'Einen Wert auswählen.');
const LIMIT_MISSING = problem('limit', 'Enter a number.', 'Eine Zahl eingeben.');

const amountError = (config: Config, field: string): FieldError[] =>
  optionalAmount(config[field]) === null
    ? [problem(field, 'Enter a number of 0 or more.', 'Eine Zahl ab 0 eingeben.')]
    : [];

function startErrors(config: Config, state: DeviceState): FieldError[] {
  const when = startWhenOf(config, state);
  if (when === null) return [problem('startWhen', 'Select what starts the flow.', 'Auswählen, was den Flow startet.')];
  if (when === 'any') return state.type === 'number' ? amountError(config, 'minimumChange') : [];
  if (when === 'becomes') return choiceOf(state, config.equals) === null ? [CHOICE_MISSING] : [];
  return [...(numberOf(config.limit) === null ? [LIMIT_MISSING] : []), ...amountError(config, 'hysteresis')];
}

function conditionErrors(config: Config, state: DeviceState): FieldError[] {
  if (conditionKindOf(config, state) === null)
    return [problem('condition', 'Select a condition.', 'Eine Bedingung auswählen.')];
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
      return missing ? [problem(field, `Enter "${argument.name.en}".`, `"${argument.name.de}" eingeben.`)] : [];
    }
    try {
      argumentValue(argument, value);
      return [];
    } catch (error) {
      if (error instanceof InvalidArgumentError) return [problemOf(field, error.text)];
      throw error;
    }
  });
}

const filterErrors = (config: Config, event: DeviceEvent): FieldError[] =>
  (event.filters ?? [])
    .filter((filter) => filterValueOf(config, filter) === null)
    .map((filter) =>
      problem(
        `${FILTER_PREFIX}${filter.key}`,
        'This value cannot be used here.',
        'Dieser Wert ist hier nicht möglich.',
      ),
    );

function stateErrors(kind: DeviceNodeKind, config: Config, part: DevicePart | null): FieldError[] {
  const key = typeof config.state === 'string' && config.state !== '' ? config.state : null;
  if (!key) return [problem('state', 'Select a state.', 'Einen Zustand auswählen.')];
  if (!part) return [];
  const state = part.states.find((candidate) => candidate.key === key);
  if (!state) return [problemOf('state', GONE_TEXTS.state)];
  if (kind === 'changed') return startErrors(config, state);
  if (kind === 'wait') return conditionErrors(config, state);
  return config.readFrom === undefined || config.readFrom === 'device' || config.readFrom === 'last'
    ? []
    : [problem('readFrom', 'Select where to read the value from.', 'Auswählen, woher der Wert gelesen wird.')];
}

function eventErrors(config: Config, part: DevicePart | null): FieldError[] {
  const key = eventKeyOf(config);
  if (!key) return [problem('event', 'Select an event.', 'Ein Ereignis auswählen.')];
  if (!part) return [];
  const event = part.events.find((candidate) => candidate.key === key);
  return event ? filterErrors(config, event) : [problemOf('event', GONE_TEXTS.event)];
}

function controlErrors(config: Config, description: DeviceDescription | null): FieldError[] {
  const [parts, key] = [partKeysOf(config), actionKeyOf(config)];
  const errors: FieldError[] =
    parts.length > 0 ? [] : [problem('parts', 'Select at least one part.', 'Mindestens einen Teil auswählen.')];
  if (!key) return [...errors, problem('action', 'Select an action.', 'Eine Aktion auswählen.')];
  if (!description) return errors;
  const found = new Map<string, FieldError>();
  for (const partKey of parts) {
    const part = partOf(description, partKey);
    const action = part?.actions.find((candidate) => candidate.key === key);
    const problems = !part
      ? [problem('parts', `${GONE_TEXTS.part.en} (${partKey})`, `${GONE_TEXTS.part.de} (${partKey})`)]
      : !action
        ? [
            problem(
              'action',
              `"${part.name.en}" does not offer this action.`,
              `"${part.name.de}" bietet diese Aktion nicht an.`,
            ),
          ]
        : argumentErrors(config, action);
    // Every part takes the same arguments: the same problem is said once.
    for (const problem of problems) found.set(`${problem.field}|${problem.message}`, problem);
  }
  return [...errors, ...found.values()];
}

function healthErrors(config: Config): FieldError[] {
  if (healthRuleOf(config)) return [];
  return config.startWhen === 'becomes'
    ? [problem('states', 'Select at least one state.', 'Mindestens einen Zustand auswählen.')]
    : [problem('startWhen', 'Select what starts the flow.', 'Auswählen, was den Flow startet.')];
}

function partErrors(kind: DeviceNodeKind, config: Config, description: DeviceDescription | null): FieldError[] {
  const key = partKeyOf(config);
  const part = key ? partOf(description, key) : null;
  const errors: FieldError[] = !key
    ? [problem('part', 'Select a part.', 'Einen Teil auswählen.')]
    : description && !part
      ? [problemOf('part', GONE_TEXTS.part)]
      : [];
  const waitFor = kind === 'wait' ? waitForOf(config) : null;
  if (kind === 'wait' && waitFor === null)
    return [...errors, problem('waitFor', 'Select what to wait for.', 'Auswählen, worauf gewartet wird.')];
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
  if (!deviceRefOf(config)) errors.push(problem('deviceId', 'Select a device.', 'Ein Gerät auswählen.'));
  else if (description === null) errors.push(problemOf('deviceId', GONE_TEXTS.device));
  const known = description ?? null;
  if (kind === 'health') errors.push(...healthErrors(config));
  else if (kind === 'control') errors.push(...controlErrors(config, known));
  else errors.push(...partErrors(kind, config, known));
  if (kind === 'changed') errors.push(...amountError(config, 'minimumInterval'));
  if (kind === 'wait') {
    if (waitSecondsOf(config) === null)
      errors.push(
        problem('timeout', 'Enter a time of at least 1 second.', 'Eine Zeit von mindestens 1 Sekunde eingeben.'),
      );
    if (![undefined, 'output', 'failure'].includes(config.onTimeout as string | undefined)) {
      errors.push(
        problem(
          'onTimeout',
          'Select what happens when the time is over.',
          'Auswählen, was nach Ablauf der Zeit passiert.',
        ),
      );
    }
  }
  if (['read', 'wait', 'control'].includes(kind) && !FAILURE_BEHAVIORS.includes(config.failureBehavior)) {
    errors.push(
      problem('failureBehavior', 'Select what happens on a failure.', 'Auswählen, was bei einem Fehler passiert.'),
    );
  }
  if (labelOf(config) === null) {
    errors.push(
      problem(
        'label',
        'Use letters, digits, "-" and "_", starting with a letter. "resource", "variables" and "flowError" are taken.',
        'Buchstaben, Ziffern, "-" und "_" verwenden, mit einem Buchstaben beginnen. "resource", "variables" und "flowError" sind vergeben.',
      ),
    );
  }
  return errors;
}
