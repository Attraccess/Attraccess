// How each executable catalogue command maps to the wire and to the state it changes. A catalogue command without an
// entry here cannot be executed.
import { ATTRIBUTE, CLUSTER, type CommandArgs, type CommandDefinition } from '../../shared/profiles';

export const ON_OFF_STATE_KEY = 'onOff.onOff';
export const LEVEL_STATE_KEY = 'levelControl.currentLevel';

/** The attribute behind each state key a command targets, for the confirmation read. */
export const ATTRIBUTE_OF: Readonly<Record<string, { clusterId: number; attributeId: number }>> = {
  [ON_OFF_STATE_KEY]: { clusterId: CLUSTER.onOff, attributeId: ATTRIBUTE.onOff.onOff },
  [LEVEL_STATE_KEY]: { clusterId: CLUSTER.levelControl, attributeId: ATTRIBUTE.levelControl.currentLevel },
};

export type ExecutableCommand = {
  stateKey: string;
  /** A second state key the command changes. */
  implies?: { stateKey: string; value: (args: CommandArgs) => unknown };
  /** The requested value; `current` is the fresh value of the state key, only read when `needsCurrent`. */
  requestedValue: (args: CommandArgs, current: unknown) => unknown;
  needsCurrent?: boolean;
  payload: (args: CommandArgs) => Record<string, unknown>;
};

const onOff = (requestedValue: ExecutableCommand['requestedValue'], needsCurrent = false): ExecutableCommand => ({
  stateKey: ON_OFF_STATE_KEY,
  requestedValue,
  needsCurrent,
  payload: () => ({}),
});

const COMMANDS: Readonly<Record<string, ExecutableCommand>> = {
  'onOff.on': onOff(() => true),
  'onOff.off': onOff(() => false),
  'onOff.toggle': onOff((_args, current) => !current, true),
  'dimmable.moveToLevelWithOnOff': {
    stateKey: LEVEL_STATE_KEY,
    implies: { stateKey: ON_OFF_STATE_KEY, value: (args) => (args.level as number) > 0 },
    requestedValue: (args) => args.level,
    // A null transition time leaves it to the device's own On/Off transition time.
    payload: (args) => ({
      level: args.level,
      transitionTime: args.transitionTime ?? null,
      optionsMask: {},
      optionsOverride: {},
    }),
  },
};

export const executableCommand = (profileKey: string, commandId: string): ExecutableCommand | undefined =>
  Object.hasOwn(COMMANDS, `${profileKey}.${commandId}`) ? COMMANDS[`${profileKey}.${commandId}`] : undefined;

/** Every state key a stored command changes. */
export function stateKeysOf(stateKey: string | null, profileKey: string | null, commandId: string | null): string[] {
  if (stateKey === null) return [];
  const implied = executableCommand(profileKey ?? '', commandId ?? '')?.implies?.stateKey;
  return implied ? [stateKey, implied] : [stateKey];
}

/** The typed arguments of a catalogue command, or null when they do not match its declaration. */
export function parseArgs(command: Pick<CommandDefinition, 'args'>, input: unknown): CommandArgs | null {
  if (input !== undefined && (typeof input !== 'object' || input === null || Array.isArray(input))) return null;
  const given = (input ?? {}) as Record<string, unknown>;
  const declared = new Set(command.args.map((argument) => argument.name));
  if (Object.keys(given).some((name) => !declared.has(name))) return null;
  const parsed: CommandArgs = {};
  for (const argument of command.args) {
    const value = Object.hasOwn(given, argument.name) ? given[argument.name] : undefined;
    if (value === undefined) {
      if (argument.required) return null;
      continue;
    }
    if (argument.type === 'boolean') {
      if (typeof value !== 'boolean') return null;
    } else {
      if (typeof value !== 'number' || !Number.isFinite(value)) return null;
      if (argument.type === 'integer' && !Number.isInteger(value)) return null;
      if (argument.min !== undefined && value < argument.min) return null;
      if (argument.max !== undefined && value > argument.max) return null;
    }
    parsed[argument.name] = value;
  }
  return parsed;
}
