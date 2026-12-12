// The settings below the value of a state node: how a value starts a flow, and what a wait waits for. Generated from the
// value's type, unit and choices in the profile catalogue.
import type { PluginFlowNodeValidationError } from '@attraccess/plugins-backend-sdk';
import { choicesOf, choiceText, UNIT_SYMBOL, type Unit } from '../../shared/profiles';
import { described, NOT_SELECTED, sameText, titled, type Text } from './common-fields';
import {
  choiceOf,
  conditionChoices,
  conditionKindOf,
  numberOf,
  optionalAmount,
  startChoices,
  startWhenOf,
  WAIT_SECONDS,
  waitSecondsOf,
  type ConditionKind,
  type Config,
  type StartWhen,
} from './state-config';
import type { ValueRef } from './offers';

export type Fields = { properties: Record<string, unknown>; required: string[] };
type Errors = PluginFlowNodeValidationError[];

const START_WHEN: Record<StartWhen, Text> = {
  any: { en: 'Any change', de: 'Jede Änderung' },
  becomes: { en: 'Becomes', de: 'Wechselt zu' },
  above: { en: 'Rises above limit', de: 'Steigt über Grenze' },
  below: { en: 'Falls below limit', de: 'Fällt unter Grenze' },
};
const CONDITION: Record<ConditionKind, Text> = {
  equals: { en: 'Equals', de: 'Ist gleich' },
  above: { en: 'Above', de: 'Über' },
  below: { en: 'Below', de: 'Unter' },
};
export const START_WHEN_TITLE: Text = { en: 'Start when', de: 'Starten bei' };
export const CONDITION_TITLE: Text = { en: 'Condition', de: 'Bedingung' };

const unitOf = (unit: Unit | null) => (unit ? { unit: UNIT_SYMBOL[unit] } : {});

/** A level without a unit counts from its lowest to its highest value: say so next to a number asked for. */
function rangeText({ value }: ValueRef, text: Text): Text {
  const { min, max } = value.constraints ?? {};
  if (value.unit !== null || min === undefined || max === undefined) return text;
  return { en: `${text.en} From ${min} to ${max}.`.trim(), de: `${text.de} Von ${min} bis ${max}.`.trim() };
}

const limitProperty = (offered: ValueRef, unit: Unit | null, title: Text, description: Text) => ({
  type: 'number',
  ...described(title, rangeText(offered, description)),
  ...unitOf(unit),
});

const equalsProperty = ({ profile, value }: ValueRef) => ({
  type: 'string',
  ...titled({ en: 'Value to reach', de: 'Zielwert' }),
  oneOf: choicesOf(profile, value),
});

/** The fields of the state changed node for a value shown in `unit`. */
export function startFields(config: Config, offered: ValueRef, unit: Unit | null): Fields {
  const when = startWhenOf(config, offered);
  const properties: Record<string, unknown> = {
    startWhen: {
      type: 'string',
      ...titled(START_WHEN_TITLE),
      oneOf: startChoices(offered).map((choice) => ({ const: choice, ...titled(START_WHEN[choice]) })),
      default: 'any',
      refreshesSchema: true,
    },
  };
  const required = ['startWhen'];
  if (when === 'any' && offered.value.type === 'number') {
    properties.minimumChange = {
      type: 'number',
      minimum: 0,
      default: 0,
      ...described(
        { en: 'Minimum change', de: 'Mindeständerung' },
        {
          en: 'Smaller changes start nothing. Measured from the value that last started the flow.',
          de: 'Kleinere Änderungen starten nichts. Gemessen ab dem Wert, der den Flow zuletzt gestartet hat.',
        },
      ),
      ...unitOf(unit),
    };
  }
  if (when === 'becomes') {
    properties.equals = equalsProperty(offered);
    required.push('equals');
  }
  if (when === 'above' || when === 'below') {
    properties.limit = limitProperty(
      offered,
      unit,
      { en: 'Limit', de: 'Grenze' },
      {
        en: 'The flow starts once per crossing.',
        de: `Der Flow startet einmal pro ${when === 'above' ? 'Überschreitung' : 'Unterschreitung'} der Grenze.`,
      },
    );
    required.push('limit');
    properties.hysteresis = {
      type: 'number',
      minimum: 0,
      default: 0,
      ...described(
        { en: 'Hysteresis', de: 'Hysterese' },
        {
          en: 'How far the value must go back past the limit before the flow can start again. With 0, a value that hovers around the limit can start the flow often.',
          de: 'Wie weit der Wert hinter die Grenze zurückgehen muss, bevor der Flow erneut starten kann. Bei 0 kann ein Wert, der um die Grenze pendelt, den Flow oft starten.',
        },
      ),
      ...unitOf(unit),
    };
  }
  properties.checkCurrent = {
    type: 'boolean',
    default: false,
    ...described(
      {
        en: 'Also check the current value after (re)connecting',
        de: 'Auch den aktuellen Wert nach dem (Neu-)Verbinden prüfen',
      },
      when === 'any'
        ? {
            en: 'Starts the flow once when the first value after a reconnect differs from the last known one. Not after a restart of Attraccess: the earlier value is no longer known then.',
            de: 'Startet den Flow einmal, wenn der erste Wert nach einer Neuverbindung vom zuletzt bekannten abweicht. Nicht nach einem Neustart von Attraccess: Der frühere Wert ist dann nicht mehr bekannt.',
          }
        : {
            en: 'Starts the flow once when the first value after a start of Attraccess or a reconnect meets the condition. Off: only a change seen as it happens starts the flow.',
            de: 'Startet den Flow einmal, wenn der erste Wert nach einem Start von Attraccess oder einer Neuverbindung die Bedingung erfüllt. Aus: Nur eine beobachtete Änderung startet den Flow.',
          },
    ),
  };
  return { properties, required };
}

/** The fields of the wait node: its condition and how long to wait. */
export function waitFields(config: Config, offered: ValueRef, unit: Unit | null): Fields {
  const isNumber = offered.value.type === 'number';
  const properties: Record<string, unknown> = {
    condition: {
      type: 'string',
      ...titled(CONDITION_TITLE),
      oneOf: conditionChoices(offered).map((choice) => ({ const: choice, ...titled(CONDITION[choice]) })),
      default: conditionChoices(offered)[0],
    },
    ...(isNumber
      ? { limit: limitProperty(offered, unit, { en: 'Compare with', de: 'Vergleichswert' }, { en: '', de: '' }) }
      : { equals: equalsProperty(offered) }),
  };
  return { properties, required: ['condition', isNumber ? 'limit' : 'equals'] };
}

export const timeoutProperty = () => ({
  type: 'integer',
  controlKind: 'duration',
  minimum: WAIT_SECONDS.min,
  maximum: WAIT_SECONDS.max,
  default: WAIT_SECONDS.default,
  ...described(
    { en: 'Timeout', de: 'Zeitlimit' },
    {
      en: 'Whatever started this flow, such as a session start or a door, waits as well. A restart of Attraccess ends the wait.',
      de: 'Was diesen Flow gestartet hat, etwa ein Sitzungsstart oder eine Tür, wartet mit. Ein Neustart von Attraccess beendet das Warten.',
    },
  ),
});

const LIMIT_MISSING = { field: 'limit', message: 'Enter a number.' };
const CHOICE_MISSING = { field: 'equals', message: 'Select a value.' };
const amountError = (config: Config, field: string): Errors =>
  optionalAmount(config[field]) === null ? [{ field, message: 'Enter a number of 0 or more.' }] : [];

export function startErrors(config: Config, offered: ValueRef): Errors {
  const when = startWhenOf(config, offered);
  if (when === null) return [{ field: 'startWhen', message: 'Select what starts the flow.' }];
  if (when === 'any') return offered.value.type === 'number' ? amountError(config, 'minimumChange') : [];
  if (when === 'becomes') return choiceOf(offered, config.equals) === null ? [CHOICE_MISSING] : [];
  return [...(numberOf(config.limit) === null ? [LIMIT_MISSING] : []), ...amountError(config, 'hysteresis')];
}

export function waitErrors(config: Config, offered: ValueRef): Errors {
  if (conditionKindOf(config, offered) === null) return [{ field: 'condition', message: 'Select a condition.' }];
  if (offered.value.type === 'number') return numberOf(config.limit) === null ? [LIMIT_MISSING] : [];
  return choiceOf(offered, config.equals) === null ? [CHOICE_MISSING] : [];
}

export const timeoutErrors = (config: Config): Errors =>
  waitSecondsOf(config) === null ? [{ field: 'timeout', message: 'Enter a time from 1 second to 24 hours.' }] : [];

// --- canvas preview --------------------------------------------------------------------------------

/** A number as the language writes it, with its unit: never split across two lines of the canvas. */
function amount(value: unknown, unit: Unit | null): Text {
  const number = numberOf(value);
  if (number === null) return { en: '?', de: '?' };
  const text = (lang: string) =>
    new Intl.NumberFormat(lang, { maximumFractionDigits: 6 }).format(number) +
    (unit ? `\u00a0${UNIT_SYMBOL[unit]}` : '');
  return { en: text('en'), de: text('de') };
}

function choice(offered: ValueRef, value: unknown): Text {
  if (choiceOf(offered, value) === null) return sameText('?');
  const text = choiceText(offered.profile, offered.value, String(value));
  return { en: text.title, de: text.translations.de.title };
}

const joined = (a: Text, b: Text): Text => ({ en: `${a.en} ${b.en}`, de: `${a.de} ${b.de}` });

export function startText(config: Config, offered: ValueRef | null): Text {
  const when = offered && startWhenOf(config, offered);
  if (!offered || !when) return NOT_SELECTED;
  const { unit } = offered.value;
  if (when === 'becomes') return joined(START_WHEN.becomes, choice(offered, config.equals));
  if (when === 'any') {
    const least = optionalAmount(config.minimumChange);
    return least && offered.value.type === 'number'
      ? joined({ en: 'Any change of at least', de: 'Jede Änderung ab' }, amount(least, unit))
      : START_WHEN.any;
  }
  const verb = when === 'above' ? { en: 'Rises above', de: 'Steigt über' } : { en: 'Falls below', de: 'Fällt unter' };
  return joined(verb, amount(config.limit, unit));
}

function secondsText(seconds: number): Text {
  if (seconds % 3600 === 0) return sameText(`${seconds / 3600}\u00a0h`);
  return sameText(seconds % 60 === 0 ? `${seconds / 60}\u00a0min` : `${seconds}\u00a0s`);
}

export function waitText(config: Config, offered: ValueRef | null): Text {
  const kind = offered && conditionKindOf(config, offered);
  const seconds = waitSecondsOf(config);
  if (!offered || !kind) return NOT_SELECTED;
  const goal =
    offered.value.type === 'number' ? amount(config.limit, offered.value.unit) : choice(offered, config.equals);
  const text = joined(CONDITION[kind], goal);
  if (seconds === null) return text;
  const limit = secondsText(seconds);
  return { en: `${text.en}, up to ${limit.en}`, de: `${text.de}, höchstens ${limit.de}` };
}
