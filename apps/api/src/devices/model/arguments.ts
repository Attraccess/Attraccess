// The arguments of an action: what a node or a test run gives, turned into the values the provider gets. A value that
// does not fit is refused before anything is sent; nothing is guessed.
import type { DeviceAction, DeviceArgument, DeviceValue } from '@attraccess/plugins-backend-sdk';
import { ARGUMENT_PREFIX, type Config } from './node-config';

export class InvalidArgumentError extends Error {
  constructor(
    readonly argument: string,
    message: string,
  ) {
    super(message);
    this.name = 'InvalidArgumentError';
  }
}

const COLOR = /^#[0-9a-f]{6}$/i;
const BOOLEANS: Readonly<Record<string, boolean>> = {
  true: true,
  false: false,
  on: true,
  off: false,
  '1': true,
  '0': false,
};

const isMissing = (argument: DeviceArgument, value: unknown): boolean =>
  value === undefined || value === null || (value === '' && argument.type !== 'text');

/** A flow template: anything with an expression in it. */
export const isTemplate = (value: unknown): value is string => typeof value === 'string' && value.includes('{{');

function numberFrom(argument: DeviceArgument, value: unknown): number {
  const amount = typeof value === 'string' && value.trim() !== '' ? Number(value.trim()) : value;
  if (typeof amount === 'number' && Number.isFinite(amount)) return amount;
  throw new InvalidArgumentError(argument.key, `"${argument.name.en}" must be a number, not "${String(value)}".`);
}

/** The nearest step of the argument: a computed 33.3 is 33 for a device that takes whole percents. */
function stepped(value: number, min: number | undefined, step: number | undefined): number {
  if (!step) return value;
  const from = min ?? 0;
  return Number((from + Math.round((value - from) / step) * step).toPrecision(12));
}

function bounded(argument: DeviceArgument & { min?: number; max?: number }, value: number): number {
  const { min, max } = argument;
  if ((min === undefined || value >= min) && (max === undefined || value <= max)) return value;
  const range = min === undefined ? `at most ${max}` : max === undefined ? `at least ${min}` : `from ${min} to ${max}`;
  throw new InvalidArgumentError(argument.key, `"${argument.name.en}" must be ${range}, not ${value}.`);
}

/** One given value as the argument's type. Throws an `InvalidArgumentError`. */
export function argumentValue(argument: DeviceArgument, value: unknown): DeviceValue {
  switch (argument.type) {
    case 'number':
      return bounded(argument, stepped(numberFrom(argument, value), argument.min, argument.step));
    case 'duration':
      return bounded({ ...argument, min: argument.min ?? 0 }, Math.round(numberFrom(argument, value)));
    case 'boolean': {
      const known = BOOLEANS[String(value).trim().toLowerCase()];
      if (known !== undefined) return known;
      throw new InvalidArgumentError(
        argument.key,
        `"${argument.name.en}" must be true or false, not "${String(value)}".`,
      );
    }
    case 'choice': {
      const choice = String(value).trim();
      if (argument.options.some((option) => option.value === choice)) return choice;
      throw new InvalidArgumentError(argument.key, `"${argument.name.en}" has no choice "${choice}".`);
    }
    case 'color': {
      const color = String(value).trim().toLowerCase();
      if (COLOR.test(color)) return color;
      throw new InvalidArgumentError(
        argument.key,
        `"${argument.name.en}" must be a colour like #ff8800, not "${color}".`,
      );
    }
    default:
      return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
}

/** Every argument of an action from `given`, by argument key. Throws an `InvalidArgumentError`. */
export function argumentValues(
  action: DeviceAction,
  given: Readonly<Record<string, unknown>>,
): Record<string, DeviceValue> {
  const values: Record<string, DeviceValue> = {};
  for (const argument of action.arguments ?? []) {
    const own = given[argument.key];
    if (!isMissing(argument, own)) values[argument.key] = argumentValue(argument, own);
    else if (argument.required && argument.default !== undefined) values[argument.key] = argument.default;
    else if (argument.required) {
      throw new InvalidArgumentError(argument.key, `"${argument.name.en}" is missing.`);
    }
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
