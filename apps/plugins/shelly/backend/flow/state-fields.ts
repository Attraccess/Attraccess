// The settings of the state changed node below its value: what starts the flow. The same fields, texts and order as in the
// Matter state changed node.
import type { PluginFlowNodeValidationError } from '@attraccess/plugins-backend-sdk';
import type { ValueDefinition } from '../state/values';
import type { Localized } from './kinds';
import { NOT_SELECTED, option, titled } from './schema';
import {
  choiceOf,
  numberOf,
  optionalAmount,
  startChoices,
  startWhenOf,
  type Config,
  type StartWhen,
} from './state-config';

export interface Fields {
  properties: Record<string, unknown>;
  required: string[];
}

const START_WHEN: Record<StartWhen, Localized> = {
  any: { en: 'Any change', de: 'Jede Änderung' },
  becomes: { en: 'Becomes', de: 'Wechselt zu' },
  above: { en: 'Rises above limit', de: 'Steigt über Grenze' },
  below: { en: 'Falls below limit', de: 'Fällt unter Grenze' },
};
export const START_WHEN_TITLE: Localized = { en: 'Start when', de: 'Starten bei' };
const ON_OFF = {
  true: { en: 'On', de: 'Ein' },
  false: { en: 'Off', de: 'Aus' },
} satisfies Record<string, Localized>;

const unitOf = ({ unit }: ValueDefinition) => (unit ? { unit } : {});

const amountProperty = (value: ValueDefinition, title: Localized, description: Localized) => ({
  type: 'number',
  minimum: 0,
  default: 0,
  ...titled(title, description),
  ...unitOf(value),
});

const minimumChangeProperty = (value: ValueDefinition) =>
  amountProperty(
    value,
    { en: 'Minimum change', de: 'Mindeständerung' },
    {
      en: 'Smaller changes start nothing. Measured from the value that last started the flow.',
      de: 'Kleinere Änderungen starten nichts. Gemessen ab dem Wert, der den Flow zuletzt gestartet hat.',
    },
  );

const equalsProperty = () => ({
  type: 'string',
  ...titled({ en: 'Value to reach', de: 'Zielwert' }),
  oneOf: [option('true', ON_OFF.true), option('false', ON_OFF.false)],
});

const limitProperty = (value: ValueDefinition, when: 'above' | 'below') => ({
  type: 'number',
  ...titled(
    { en: 'Limit', de: 'Grenze' },
    {
      en: 'The flow starts once per crossing.',
      de: `Der Flow startet einmal pro ${when === 'above' ? 'Überschreitung' : 'Unterschreitung'} der Grenze.`,
    },
  ),
  ...unitOf(value),
});

const hysteresisProperty = (value: ValueDefinition) =>
  amountProperty(
    value,
    { en: 'Hysteresis', de: 'Hysterese' },
    {
      en: 'How far the value must go back past the limit before the flow can start again. With 0, a value that hovers around the limit can start the flow often.',
      de: 'Wie weit der Wert hinter die Grenze zurückgehen muss, bevor der Flow erneut starten kann. Bei 0 kann ein Wert, der um die Grenze pendelt, den Flow oft starten.',
    },
  );

const checkCurrentProperty = (when: StartWhen | null) => ({
  type: 'boolean',
  default: false,
  ...titled(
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
});

function conditionFields(when: StartWhen | null, value: ValueDefinition): Fields {
  if (when === 'becomes') return { properties: { equals: equalsProperty() }, required: ['equals'] };
  if (when === 'above' || when === 'below') {
    return {
      properties: { limit: limitProperty(value, when), hysteresis: hysteresisProperty(value) },
      required: ['limit'],
    };
  }
  const isNumber = when === 'any' && value.type === 'number';
  return { properties: isNumber ? { minimumChange: minimumChangeProperty(value) } : {}, required: [] };
}

export function startFields(config: Config, value: ValueDefinition): Fields {
  const when = startWhenOf(config, value);
  const condition = conditionFields(when, value);
  return {
    properties: {
      startWhen: {
        type: 'string',
        ...titled(START_WHEN_TITLE),
        oneOf: startChoices(value).map((choice) => option(choice, START_WHEN[choice])),
        default: 'any',
        refreshesSchema: true,
      },
      ...condition.properties,
      checkCurrent: checkCurrentProperty(when),
    },
    required: ['startWhen', ...condition.required],
  };
}

const amountError = (config: Config, field: string): PluginFlowNodeValidationError[] =>
  optionalAmount(config[field]) === null ? [{ field, message: 'Enter a number of 0 or more.' }] : [];

export function startErrors(config: Config, value: ValueDefinition): PluginFlowNodeValidationError[] {
  const when = startWhenOf(config, value);
  if (when === null) return [{ field: 'startWhen', message: 'Select what starts the flow.' }];
  if (when === 'any') return value.type === 'number' ? amountError(config, 'minimumChange') : [];
  if (when === 'becomes') {
    return choiceOf(config.equals) === null ? [{ field: 'equals', message: 'Select a value.' }] : [];
  }
  const limit = numberOf(config.limit) === null ? [{ field: 'limit', message: 'Enter a number.' }] : [];
  return [...limit, ...amountError(config, 'hysteresis')];
}

// --- canvas preview --------------------------------------------------------------------------------

/** A number as the language writes it, with its unit: never split across two lines of the canvas. */
function amount(value: unknown, { unit }: ValueDefinition): Localized {
  const number = numberOf(value);
  if (number === null) return { en: '?', de: '?' };
  const text = (language: string) =>
    new Intl.NumberFormat(language, { maximumFractionDigits: 6 }).format(number) + (unit ? `\u00a0${unit}` : '');
  return { en: text('en'), de: text('de') };
}

const joined = (a: Localized, b: Localized): Localized => ({ en: `${a.en} ${b.en}`, de: `${a.de} ${b.de}` });

export function startText(config: Config, value: ValueDefinition | null): Localized {
  const when = value && startWhenOf(config, value);
  if (!value || !when) return NOT_SELECTED;
  if (when === 'becomes') {
    const choice = choiceOf(config.equals);
    return joined(START_WHEN.becomes, choice === null ? { en: '?', de: '?' } : ON_OFF[choice ? 'true' : 'false']);
  }
  if (when === 'any') {
    const least = value.type === 'number' ? optionalAmount(config.minimumChange) : 0;
    return least
      ? joined({ en: 'Any change of at least', de: 'Jede Änderung ab' }, amount(least, value))
      : START_WHEN.any;
  }
  const verb = when === 'above' ? { en: 'Rises above', de: 'Steigt über' } : { en: 'Falls below', de: 'Fällt unter' };
  return joined(verb, amount(config.limit, value));
}
