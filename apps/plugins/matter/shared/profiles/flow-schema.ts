// The flow node's configuration fields of a profile command, generated from the manifest (D11): the same control kinds,
// bounds, choices and texts the device page draws. A new profile in the manifest gets its flow node fields with no code.
import type { ArgumentAvailability } from './capability-state';
import { argumentControl, COLOR_INPUT, editableArguments } from './controls';
import { argumentToDisplay } from './converters';
import { localized, profileLabel } from './labels';
import type { CommandArgument, CommandDefinition, ControlKind, ProfileDefinition, ProfileWarning } from './types';

/** Config fields of the command's arguments are named `arg_<name>`; a `color` command's picked colour `arg_color`. */
export const ARG_PREFIX = 'arg_';

/** The editor's widget for a control kind (core flow editor hint `controlKind`); `number`/`toggle` are plain fields. */
const EDITOR_KIND: Partial<Record<ControlKind, string>> = {
  slider: 'slider',
  position: 'position',
  colorTemperature: 'colorTemperature',
  color: 'color',
  modeSelect: 'modeSelect',
  duration: 'duration',
};

/** What every endpoint of the node offers for one argument: the tightest bounds and the shared choices. */
export function intersectAvailability(list: readonly ArgumentAvailability[]): ArgumentAvailability | null {
  if (list.length === 0) return null;
  const numbers = (values: (number | null)[]) => values.filter((value): value is number => value !== null);
  const mins = numbers(list.map((entry) => entry.min));
  const maxes = numbers(list.map((entry) => entry.max));
  const steps = numbers(list.map((entry) => entry.step));
  const optionLists = list.map((entry) => entry.options).filter((options): options is number[] => options !== null);
  return {
    name: list[0].name,
    available: list.every((entry) => entry.available),
    min: mins.length > 0 ? Math.max(...mins) : null,
    max: maxes.length > 0 ? Math.min(...maxes) : null,
    step: steps.length > 0 ? Math.max(...steps) : null,
    options:
      optionLists.length > 0
        ? optionLists.reduce((shared, options) => shared.filter((value) => options.includes(value)))
        : null,
  };
}

/** Shown bounds: the converter may turn the order around (mireds to kelvin). */
function displayRange(argument: CommandArgument, availability: ArgumentAvailability | null) {
  const wireMin = availability?.min ?? argument.min;
  const wireMax = availability?.max ?? argument.max;
  const shown = [wireMin, wireMax].map((wire) =>
    wire === undefined || wire === null ? null : argumentToDisplay(argument.converter, wire),
  );
  const known = shown.filter((value): value is number => value !== null);
  if (known.length < 2) return { minimum: shown[0] ?? undefined, maximum: shown[1] ?? undefined };
  return { minimum: Math.round(Math.min(...known)), maximum: Math.round(Math.max(...known)) };
}

/** The fields of an object that are not undefined (a JSON schema leaves an unknown bound out). */
const defined = (fields: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined));

/** The label, description and unit every argument property has. */
const baseOf = (argument: CommandArgument) => ({
  ...localized(argument.labelKey),
  ...(argument.unit ? { unit: argument.unit } : {}),
});

function booleanProperty(argument: CommandArgument): Record<string, unknown> {
  return {
    ...baseOf(argument),
    type: 'boolean',
    ...(typeof argument.default === 'boolean' ? { default: argument.default } : {}),
  };
}

/** The choices the device offers (every one when it does not say), the first of them preselected. */
function enumProperty(argument: CommandArgument, availability: ArgumentAvailability | null): Record<string, unknown> {
  const offered = availability?.options ?? null;
  const options = (argument.options ?? []).filter((option) => offered === null || offered.includes(option.value));
  return {
    ...baseOf(argument),
    type: 'integer',
    controlKind: 'modeSelect',
    oneOf: options.map((option) => ({ const: option.value, ...localized(option.labelKey) })),
    ...(options.length > 0 ? { default: options[0].value } : {}),
  };
}

/**
 * Shown bounds and step of a number. A step only counts without a converter (a step in mireds is none in kelvin); the
 * lowest value the device takes is then a multiple of it (a valve with LevelStep 10 opens 10 %, 20 %, …).
 */
function numericBounds(argument: CommandArgument, availability: ArgumentAvailability | null) {
  const { minimum, maximum } = displayRange(argument, availability);
  const step = argument.converter === undefined ? (availability?.step ?? argument.step ?? null) : null;
  const aligned = step !== null && step > 1 && minimum !== undefined ? Math.ceil(minimum / step) * step : minimum;
  return { minimum: aligned, maximum, multipleOf: step !== null && step > 0 ? step : undefined };
}

/** A number, a level or a duration, with the editor widget of its control kind. */
function numericProperty(
  argument: CommandArgument,
  availability: ArgumentAvailability | null,
): Record<string, unknown> {
  const { minimum, maximum, multipleOf } = numericBounds(argument, availability);
  const controlKind = EDITOR_KIND[argumentControl(argument)];
  const fallback =
    typeof argument.default === 'number' ? argumentToDisplay(argument.converter, argument.default) : null;
  // A slider needs a value to save: its default, else its lowest.
  const initial = fallback ?? (controlKind && controlKind !== 'duration' ? minimum : undefined);
  return {
    ...baseOf(argument),
    type: argument.type === 'number' ? 'number' : 'integer',
    ...defined({ controlKind, minimum, maximum, multipleOf, default: initial }),
  };
}

/** One argument as a JSON schema property. */
export function argumentProperty(
  argument: CommandArgument,
  availability: ArgumentAvailability | null,
): Record<string, unknown> {
  if (argument.type === 'boolean') return booleanProperty(argument);
  if (argument.type === 'enum') return enumProperty(argument, availability);
  return numericProperty(argument, availability);
}

/**
 * The config properties of a command: one per argument the user sets (`arg_<name>`), offered on every endpoint
 * (`availability` per argument name, already intersected), and which of them are required.
 */
export function commandProperties(
  command: CommandDefinition,
  availability: ReadonlyMap<string, ArgumentAvailability | null> = new Map(),
): { properties: Record<string, Record<string, unknown>>; required: string[] } {
  const properties: Record<string, Record<string, unknown>> = {};
  const required: string[] = [];
  if (command.control === 'color') {
    properties[`${ARG_PREFIX}${COLOR_INPUT}`] = {
      type: 'string',
      controlKind: 'color',
      pattern: '^#[0-9a-fA-F]{6}$',
      default: '#ffffff',
      ...localized(command.labelKey),
    };
    required.push(`${ARG_PREFIX}${COLOR_INPUT}`);
  }
  for (const argument of editableArguments(command)) {
    const offered = availability.get(argument.name) ?? null;
    if (offered && !offered.available) continue;
    const name = `${ARG_PREFIX}${argument.name}`;
    properties[name] = argumentProperty(argument, offered);
    if (argument.required) required.push(name);
  }
  return { properties, required };
}

/** The shown values of a config (`arg_<name>` fields) by argument name, for `toWireArguments`. */
export function shownArguments(config: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(config)
      .filter(([key]) => key.startsWith(ARG_PREFIX))
      .map(([key, value]) => [key.slice(ARG_PREFIX.length), value]),
  );
}

/** The read-only notice a profile's warning shows in the node. */
export function warningProperty(warning: ProfileWarning): Record<string, unknown> {
  const key = `profiles.warnings.${warning}`;
  return {
    type: 'string',
    readOnly: true,
    controlKind: 'notice',
    noticeStatus: warning === 'physicalSecurity' ? 'warning' : 'info',
    title: profileLabel(`${key}.title`, 'en'),
    description: profileLabel(`${key}.description`, 'en'),
    translations: {
      de: { title: profileLabel(`${key}.title`, 'de'), description: profileLabel(`${key}.description`, 'de') },
    },
  };
}

/** `<profile>.<command>`: how the node stores its command. */
export const commandRef = (profile: Pick<ProfileDefinition, 'key'>, command: Pick<CommandDefinition, 'id'>) =>
  `${profile.key}.${command.id}`;
