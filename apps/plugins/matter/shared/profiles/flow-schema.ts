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

/** One argument as a JSON schema property. */
export function argumentProperty(
  argument: CommandArgument,
  availability: ArgumentAvailability | null,
): Record<string, unknown> {
  const control = argumentControl(argument);
  const text = localized(argument.labelKey);
  const base = { ...text, ...(argument.unit ? { unit: argument.unit } : {}) };
  if (argument.type === 'boolean') {
    return {
      ...base,
      type: 'boolean',
      ...(typeof argument.default === 'boolean' ? { default: argument.default } : {}),
    };
  }
  if (argument.type === 'enum') {
    const offered = availability?.options ?? null;
    const options = (argument.options ?? []).filter((option) => offered === null || offered.includes(option.value));
    return {
      ...base,
      type: 'integer',
      controlKind: 'modeSelect',
      oneOf: options.map((option) => ({ const: option.value, ...localized(option.labelKey) })),
      ...(options.length > 0 ? { default: options[0].value } : {}),
    };
  }
  const range = displayRange(argument, availability);
  const step = availability?.step ?? argument.step;
  const shownStep = step === undefined || step === null ? undefined : argumentToDisplay(argument.converter, step);
  const deviceStep =
    typeof shownStep === 'number' && shownStep > 1 && argument.converter === undefined ? shownStep : undefined;
  // The lowest value the device takes is a multiple of its step (a valve with LevelStep 10 opens 10 %, 20 %, …).
  const minimum =
    deviceStep !== undefined && range.minimum !== undefined
      ? Math.ceil(range.minimum / deviceStep) * deviceStep
      : range.minimum;
  const { maximum } = range;
  const editorKind = EDITOR_KIND[control];
  const fallback =
    typeof argument.default === 'number' ? argumentToDisplay(argument.converter, argument.default) : null;
  // A slider needs a value to save: its default, else its lowest.
  const initial = fallback ?? (editorKind && editorKind !== 'duration' ? minimum : undefined);
  return {
    ...base,
    type: argument.type === 'number' ? 'number' : 'integer',
    ...(editorKind ? { controlKind: editorKind } : {}),
    ...(minimum !== undefined ? { minimum } : {}),
    ...(maximum !== undefined ? { maximum } : {}),
    ...(shownStep && shownStep > 0 && argument.converter === undefined ? { multipleOf: shownStep } : {}),
    ...(initial !== undefined && initial !== null ? { default: initial } : {}),
  };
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
