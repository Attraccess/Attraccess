// The arguments of an action: what a node or a test run gives, turned into the values the provider gets. A value that
// does not fit is refused before anything is sent; nothing is guessed.
import type { DeviceAction, DeviceArgument, DeviceText, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { ARGUMENT_PREFIX, type Config } from './node-config';

export class InvalidArgumentError extends Error {
  constructor(
    readonly argument: string,
    /** The message for people in their language. */
    readonly text: DeviceText,
  ) {
    super(text.en);
    this.name = 'InvalidArgumentError';
  }
}

/** A refusal that starts with the name of the argument. */
const refused = ({ key, name }: DeviceArgument, en: string, de: string): InvalidArgumentError =>
  new InvalidArgumentError(key, { en: `"${name.en}" ${en}`, de: `"${name.de}" ${de}` });

const COLOR = /^#[0-9a-f]{6}$/i;
const BOOLEANS: Readonly<Record<string, boolean>> = {
  true: true,
  false: false,
  on: true,
  off: false,
  '1': true,
  '0': false,
};

export const isMissing = (argument: DeviceArgument, value: unknown): boolean =>
  value === undefined || value === null || (value === '' && argument.type !== 'text');

/** A flow template: anything with an expression in it. */
export const isTemplate = (value: unknown): value is string => typeof value === 'string' && value.includes('{{');

function numberFrom(argument: DeviceArgument, value: unknown): number {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
  if (typeof amount === 'number' && Number.isFinite(amount)) return amount;
  throw refused(
    argument,
    `must be a number, not "${String(value)}".`,
    `muss eine Zahl sein, nicht "${String(value)}".`,
  );
}

/** The nearest step of the argument: a computed 33.3 is 33 for a device that takes whole percents. */
function stepped(value: number, min: number | undefined, step: number | undefined): number {
  if (!step) return value;
  const from = min ?? 0;
  return Number((from + Math.round((value - from) / step) * step).toPrecision(12));
}

const isWithin = ({ min, max }: { min?: number; max?: number }, value: number): boolean =>
  (min === undefined || value >= min) && (max === undefined || value <= max);

/**
 * The step nearest to `given` that lies in the range. A value in the range can round to a step behind its end (48 of 10
 * to 48 in steps of 5): it takes the last step before. What is outside is refused by the number that was given.
 */
function bounded(argument: DeviceArgument & { min?: number; max?: number }, given: number, step?: number): number {
  const { min, max } = argument;
  const value = stepped(given, min, step);
  if (isWithin(argument, value)) return value;
  if (step && isWithin(argument, given)) {
    const inside = Number((value + (value > given ? -step : step)).toPrecision(12));
    return isWithin(argument, inside) ? inside : given;
  }
  const [en, de] =
    min === undefined
      ? [`at most ${max}`, `höchstens ${max}`]
      : max === undefined
        ? [`at least ${min}`, `mindestens ${min}`]
        : [`from ${min} to ${max}`, `von ${min} bis ${max}`];
  throw refused(argument, `must be ${en}, not ${given}.`, `muss ${de} sein, nicht ${given}.`);
}

/** One given value as the argument's type. Throws an `InvalidArgumentError`. */
export function argumentValue(argument: DeviceArgument, value: unknown): DeviceValue {
  switch (argument.type) {
    case 'number':
      return bounded(argument, numberFrom(argument, value), argument.step);
    case 'duration':
      return bounded({ ...argument, min: argument.min ?? 0 }, Math.round(numberFrom(argument, value)));
    case 'boolean': {
      const known = BOOLEANS[String(value).trim().toLowerCase()];
      if (known !== undefined) return known;
      throw refused(
        argument,
        `must be true or false, not "${String(value)}".`,
        `muss true oder false sein, nicht "${String(value)}".`,
      );
    }
    case 'choice': {
      const choice = String(value).trim();
      if (argument.options.some((option) => option.value === choice)) return choice;
      throw refused(argument, `has no choice "${choice}".`, `hat keine Auswahl "${choice}".`);
    }
    case 'color': {
      const color = String(value).trim().toLowerCase();
      if (COLOR.test(color)) return color;
      throw refused(
        argument,
        `must be a colour like #ff8800, not "${color}".`,
        `muss eine Farbe wie #ff8800 sein, nicht "${color}".`,
      );
    }
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}

/** What the provider gets when the argument is left empty; undefined when that is nothing. */
export const valueWhenEmpty = ({ required, default: value }: DeviceArgument): DeviceValue | undefined =>
  required ? value : undefined;

/** Every argument of an action from `given`, by argument key. Throws an `InvalidArgumentError`. */
export function argumentValues(
  action: DeviceAction,
  given: Readonly<Record<string, unknown>>,
): Record<string, DeviceValue> {
  const values: Record<string, DeviceValue> = {};
  for (const argument of action.arguments ?? []) {
    const own = given[argument.key];
    const value = isMissing(argument, own) ? valueWhenEmpty(argument) : argumentValue(argument, own);
    if (value !== undefined) values[argument.key] = value;
    else if (argument.required) throw refused(argument, 'is missing.', 'fehlt.');
  }
  return values;
}

/** The arguments as a control node saves them, with each template filled in once. */
export function configuredArguments(config: Config, compile: (template: string) => string): Record<string, unknown> {
  const given: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(config)) {
    if (!key.startsWith(ARGUMENT_PREFIX)) continue;
    given[key.slice(ARGUMENT_PREFIX.length)] = isTemplate(value) ? compile(value) : value;
  }
  return given;
}
