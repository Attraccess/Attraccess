// The arguments of one command as the fields a person fills in: bounds and choices in shown units, narrowed by what the
// device reports, the value a field starts from, and whether what was entered can be sent. Manifest-driven only.
import {
  argumentControl,
  argumentToDisplay,
  COLOR_INPUT,
  editableArguments,
  toWireArguments,
  type ArgumentOption,
  type CapabilityValueState,
  type CommandArgs,
  type CommandArgument,
  type CommandAvailability,
  type CommandDefinition,
  type ControlKind,
} from '../../../../shared/profiles';

/** What a person entered: text of a number field, an enum's wire value, a switch, or a picked colour (`#rrggbb`). */
export type InputValue = string | number | boolean;
export type InputValues = Readonly<Record<string, InputValue>>;

export interface ArgumentField {
  argument: CommandArgument;
  kind: ControlKind;
  /** Bounds in shown units (after the converter); null: unbounded. */
  min: number | null;
  max: number | null;
  step: number;
  /** Whole numbers only. */
  integer: boolean;
  /** The choices offered now (an `enum` argument), in manifest order. */
  options: readonly ArgumentOption[] | null;
}

const shown = (argument: CommandArgument, wire: number | null | undefined) =>
  wire === null || wire === undefined ? null : argumentToDisplay(argument.converter, wire);

/** The fields of a command's arguments the device offers now. */
export function argumentFields(command: CommandDefinition, availability?: CommandAvailability): ArgumentField[] {
  return editableArguments(command).flatMap((argument) => {
    const now = availability?.arguments.find((entry) => entry.name === argument.name);
    if (now && !now.available) return [];
    // A converter can turn the order around (mireds → kelvin).
    const bounds = [shown(argument, now?.min ?? argument.min), shown(argument, now?.max ?? argument.max)];
    const known = bounds.filter((bound): bound is number => bound !== null);
    const [lowest, max] = known.length === 2 ? [Math.min(...known), Math.max(...known)] : bounds;
    const offered = now?.options ? new Set(now.options) : null;
    const options = argument.options?.filter((option) => !offered || offered.has(option.value)) ?? null;
    const step = argument.converter ? 1 : (now?.step ?? argument.step ?? 1);
    // The device's steps count from zero (a valve's LevelStep 10: 10, 20, … 100), so the lowest value is a step too.
    const min = lowest !== null && step > 1 ? Math.ceil(lowest / step) * step : lowest;
    return [
      {
        argument,
        kind: argumentControl(argument),
        min,
        max,
        step,
        integer: argument.converter === undefined && argument.type !== 'number',
        options,
      },
    ];
  });
}

/**
 * The value a field starts from: the current value it reflects when that is known and in the same unit (and, for an
 * optional field, within its bounds), else empty (an enum field takes its first choice, a switch starts off).
 */
export function initialValue(field: ArgumentField, values: readonly CapabilityValueState[]): InputValue {
  const { argument } = field;
  const reflected = argument.reflects ? values.find((value) => value.key === argument.reflects) : undefined;
  if (field.kind === 'toggle') return reflected?.value === true;
  if (field.options) {
    const current = field.options.find((option) => option.key === reflected?.value);
    return (current ?? field.options[0])?.value ?? '';
  }
  if (typeof reflected?.value === 'number' && (reflected.unit ?? null) === (argument.unit ?? null)) {
    const current = String(reflected.value);
    // A current value that may not be sent (a closed valve's 0 %) must not block an optional field: it starts empty.
    return argument.required || isValid(field, current) ? current : '';
  }
  return '';
}

/** A number field's text as a number, null when empty and NaN when it is not a number. */
export function numberOf(value: InputValue | undefined): number | null {
  if (typeof value === 'number') return value;
  if (typeof value !== 'string' || value.trim() === '') return null;
  return Number(value);
}

/** Whether a field's value can be sent: a required field is set, a number is a number within the bounds and on a step. */
export function isValid(field: ArgumentField, value: InputValue | undefined): boolean {
  if (field.kind === 'toggle') return true;
  if (field.options) return field.options.some((option) => option.value === value) || !field.argument.required;
  const number = numberOf(value);
  if (number === null) return !field.argument.required;
  if (!Number.isFinite(number) || (field.integer && !Number.isInteger(number))) return false;
  if (field.step > 1 && number % field.step !== 0 && number !== field.max) return false;
  return (field.min === null || number >= field.min) && (field.max === null || number <= field.max);
}

/** The wire arguments of what was entered; empty fields are left out (the command's defaults apply). */
export function wireArguments(command: CommandDefinition, fields: readonly ArgumentField[], values: InputValues) {
  const entered: Record<string, unknown> = {};
  if (typeof values[COLOR_INPUT] === 'string') entered[COLOR_INPUT] = values[COLOR_INPUT];
  for (const field of fields) {
    const value = values[field.argument.name];
    entered[field.argument.name] = typeof value === 'boolean' ? value : (numberOf(value) ?? undefined);
  }
  return toWireArguments(command, entered) satisfies CommandArgs;
}
