// The arguments of a profile command as Attraccess asks for them, generated from the manifest: the same kinds, bounds and
// choices the device page draws. `toShown` turns what was entered back into what `toWireArguments` takes.
import type { DeviceArgument, DeviceOption, DeviceValue } from '@attraccess/plugins-backend-sdk';
import {
  argumentControl,
  argumentToDisplay,
  COLOR_INPUT,
  editableArguments,
  localized,
  UNIT_SYMBOL,
  type ArgumentAvailability,
  type CommandArgument,
  type CommandDefinition,
} from '../../shared/profiles';

type NumberArgument = Extract<DeviceArgument, { type: 'number' }>;

const baseOf = (argument: CommandArgument) => ({
  key: argument.name,
  name: localized(argument.labelKey),
  ...(argument.required ? { required: true } : {}),
});

/** Shown bounds: the converter may turn the order around (mireds to kelvin). */
function displayRange(argument: CommandArgument, availability: ArgumentAvailability | null) {
  const shown = (wire: number | undefined) =>
    wire === undefined ? undefined : (argumentToDisplay(argument.converter, wire) ?? undefined);
  const first = shown(availability?.min ?? argument.min);
  const last = shown(availability?.max ?? argument.max);
  if (first === undefined || last === undefined) return { min: first, max: last };
  return { min: Math.round(Math.min(first, last)), max: Math.round(Math.max(first, last)) };
}

/**
 * Shown bounds and step of a number. A step only counts without a converter (a step in mireds is none in kelvin); the
 * lowest value the device takes is then a multiple of it (a valve with LevelStep 10 opens 10 %, 20 %, …). One whose steps
 * miss the maximum is left out: the command service moves a value between them to the nearest the device takes.
 */
function numericBounds(argument: CommandArgument, availability: ArgumentAvailability | null) {
  const { min, max } = displayRange(argument, availability);
  const whole = argument.type === 'integer' ? 1 : undefined;
  const step = argument.converter === undefined ? (availability?.step ?? argument.step ?? null) : null;
  if (step === null || step <= 0) return { min, max, step: whole };
  const aligned = min === undefined ? undefined : Math.ceil(min / step) * step;
  const reachesMax = max === undefined || (max - (aligned ?? 0)) % step === 0;
  return reachesMax ? { min: aligned, max, step } : { min: aligned, max, step: whole };
}

/** The fields that are known: an unknown bound is left out. */
const defined = <T extends object>(fields: T): T =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined)) as T;

const WIDGETS: Partial<Record<string, NumberArgument['control']>> = {
  slider: 'slider',
  position: 'position',
  colorTemperature: 'colorTemperature',
};

function numericArgument(argument: CommandArgument, availability: ArgumentAvailability | null): DeviceArgument {
  const { min, max, step } = numericBounds(argument, availability);
  const fallback =
    typeof argument.default === 'number'
      ? (argumentToDisplay(argument.converter, argument.default) ?? undefined)
      : undefined;
  const kind = argumentControl(argument);
  if (kind === 'duration')
    return { ...baseOf(argument), type: 'duration', ...defined({ min, max, default: fallback }) };
  const control = WIDGETS[kind];
  const unit = argument.unit && UNIT_SYMBOL[argument.unit];
  return {
    ...baseOf(argument),
    type: 'number',
    // A slider always has a position: its default, else its lowest.
    ...defined({ min, max, step, unit, control, default: fallback ?? (control ? min : undefined) }),
  };
}

/** The choices the device offers (every one when it does not say), the first of them preselected. */
function choiceArgument(argument: CommandArgument, availability: ArgumentAvailability | null): DeviceArgument {
  const offered = availability?.options ?? null;
  const options = (argument.options ?? [])
    .filter((option) => offered === null || offered.includes(option.value))
    .map((option): DeviceOption => ({ value: option.key, name: localized(option.labelKey) }));
  return { ...baseOf(argument), type: 'choice', options, ...(options[0] ? { default: options[0].value } : {}) };
}

function argumentOf(argument: CommandArgument, availability: ArgumentAvailability | null): DeviceArgument {
  if (argument.type === 'enum') return choiceArgument(argument, availability);
  if (argument.type !== 'boolean') return numericArgument(argument, availability);
  const fallback = typeof argument.default === 'boolean' ? { default: argument.default } : {};
  return { ...baseOf(argument), type: 'boolean', ...fallback };
}

/** One argument per value the user sets; what the device does not take is left out. */
export function describeArguments(
  command: CommandDefinition,
  availability: readonly ArgumentAvailability[],
): DeviceArgument[] {
  const color: DeviceArgument[] =
    command.control === 'color'
      ? [{ key: COLOR_INPUT, name: localized(command.labelKey), type: 'color', required: true, default: '#ffffff' }]
      : [];
  const others = editableArguments(command).flatMap((argument) => {
    const offered = availability.find((entry) => entry.name === argument.name) ?? null;
    return offered && !offered.available ? [] : [argumentOf(argument, offered)];
  });
  return [...color, ...others];
}

/** The given arguments with each choice as the number the device knows it by. */
export function toShown(command: CommandDefinition, given: Readonly<Record<string, DeviceValue>>) {
  const shown: Record<string, DeviceValue> = { ...given };
  for (const { name, options } of command.args) {
    const option = options?.find((candidate) => candidate.key === given[name]);
    if (option) shown[name] = option.value;
  }
  return shown;
}
