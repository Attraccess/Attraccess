// How a profile's commands are laid out as controls, from the manifest alone. Both renderers use this: the device
// page's React renderer and the flow node's generated JSON schema. Nothing here knows a device type.
import { argumentToWire, colorArguments } from './converters';
import type { CommandArgs } from './commands';
import type { CommandArgument, CommandDefinition, ControlGroup, ControlKind, ProfileDefinition } from './types';

/** The control kind an argument is drawn with: its own, or the default of its type. */
export function argumentControl(argument: Pick<CommandArgument, 'control' | 'type'>): ControlKind {
  if (argument.control) return argument.control;
  switch (argument.type) {
    case 'boolean':
      return 'toggle';
    case 'enum':
      return 'modeSelect';
    case 'duration':
      return 'duration';
    default:
      return 'number';
  }
}

/** A group of controls drawn together, with the commands of the profile it holds, in order. */
export interface ControlLayoutGroup {
  key: string;
  labelKey: string | null;
  reflects: string | null;
  commands: CommandDefinition[];
}

/**
 * The profile's controls in their groups and order. Only the commands in `offered` (all when omitted) appear; a
 * command in no group gets a group of its own; an empty group is left out.
 */
export function controlLayout(profile: ProfileDefinition, offered?: ReadonlySet<string>): ControlLayoutGroup[] {
  const isOffered = (id: string) => offered === undefined || offered.has(id);
  const byId = new Map(profile.commands.map((command) => [command.id, command]));
  const grouped = new Set<string>();
  const groups: ControlLayoutGroup[] = (profile.controlGroups ?? []).map((group: ControlGroup) => {
    group.commands.forEach((id) => grouped.add(id));
    return {
      key: group.key,
      labelKey: group.labelKey,
      reflects: group.reflects ?? null,
      commands: group.commands.flatMap((id) => {
        const command = byId.get(id);
        return command && isOffered(id) ? [command] : [];
      }),
    };
  });
  for (const command of profile.commands) {
    if (grouped.has(command.id) || !isOffered(command.id)) continue;
    groups.push({ key: command.id, labelKey: null, reflects: null, commands: [command] });
  }
  return groups.filter((group) => group.commands.length > 0);
}

/** The arguments a user sets for a command: a `color` command's colour arguments are one picked colour. */
export function editableArguments(command: CommandDefinition): CommandArgument[] {
  if (command.control !== 'color') return [...command.args];
  const colour = new Set(command.colorSpace === 'xy' ? ['colorX', 'colorY'] : ['hue', 'saturation']);
  return command.args.filter((argument) => !colour.has(argument.name));
}

/** The name under which a `color` command's picked colour (`#rrggbb`) travels with the shown arguments. */
export const COLOR_INPUT = 'color';

/**
 * The wire arguments of a command from the values a person entered (shown units: percent, kelvin, a picked colour).
 * Values that are empty or not numbers are left out; the command's own validation decides what is missing.
 */
export function toWireArguments(command: CommandDefinition, shown: Readonly<Record<string, unknown>>): CommandArgs {
  const args: CommandArgs = {};
  if (command.control === 'color' && typeof shown[COLOR_INPUT] === 'string') {
    Object.assign(args, colorArguments(command.colorSpace ?? 'hs', shown[COLOR_INPUT]) ?? {});
  }
  for (const argument of editableArguments(command)) {
    const value = shown[argument.name];
    if (typeof value === 'boolean' && argument.type === 'boolean') args[argument.name] = value;
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const wire = argumentToWire(argument.converter, value);
    args[argument.name] = argument.type === 'number' ? wire : Math.round(wire);
  }
  return args;
}

/** Whether a command takes anything a person has to set: a `button` sends at once. */
export const hasInputs = (command: CommandDefinition): boolean =>
  command.control === 'color' || editableArguments(command).length > 0;
