// How each catalogue command maps to the wire and to the state it changes, derived from the manifest (`effect`): no
// per-device-type code. A command without an effect cannot be executed: nothing could confirm it.
import {
  ATTRIBUTE,
  CLUSTER,
  isProfileKey,
  profileDefinition,
  type AttributeSource,
  type CommandArgs,
  type CommandDefinition,
  type ClusterName,
  type ProfileDefinition,
  type RequestedValue,
  type WireValue,
} from '../../shared/profiles';

export const ON_OFF_STATE_KEY = 'onOff.onOff';
export const LEVEL_STATE_KEY = 'levelControl.currentLevel';

const stateKeyOfSource = (source: AttributeSource) => `${source.cluster}.${source.attribute}`;

/** The cluster and attribute behind a state key (`<cluster>.<attribute>`), for the confirmation read. */
export function attributeOfStateKey(stateKey: string): { clusterId: number; attributeId: number } | undefined {
  const [cluster, attribute] = stateKey.split('.');
  if (!Object.hasOwn(CLUSTER, cluster)) return undefined;
  const attributes = ATTRIBUTE[cluster as ClusterName] as Readonly<Record<string, number>>;
  if (!Object.hasOwn(attributes, attribute)) return undefined;
  return { clusterId: CLUSTER[cluster as ClusterName], attributeId: attributes[attribute] };
}

export type ExecutableCommand = {
  kind: 'invoke' | 'writeAttribute';
  /** The state key whose report confirms the command. */
  stateKey: string;
  /** A second state key the command changes. */
  implies?: { stateKey: string; value: (args: CommandArgs) => unknown };
  /** The requested value; `current` is the fresh value of the state key, only read when `needsCurrent`. */
  requestedValue: (args: CommandArgs, current: unknown) => unknown;
  needsCurrent?: boolean;
  /** Other reported values that also confirm the command. */
  also: readonly WireValue[];
  /** The invoke's fields, or for a write the value written (under `value`). */
  payload: (args: CommandArgs) => Record<string, unknown>;
  /** Sent as a timed interaction. */
  timed: boolean;
};

function requestedOf(requested: RequestedValue): Pick<ExecutableCommand, 'requestedValue' | 'needsCurrent'> {
  if ('const' in requested) return { requestedValue: () => requested.const };
  if ('arg' in requested) return { requestedValue: (args) => args[requested.arg] };
  return { requestedValue: (_args, current) => !current, needsCurrent: true };
}

/** The declared arguments as the invoke's fields: given ones, else their default; constant fields first. */
function fieldsOf(command: CommandDefinition, args: CommandArgs): Record<string, unknown> {
  const fields: Record<string, unknown> = command.kind === 'invoke' ? { ...(command.fields ?? {}) } : {};
  for (const argument of command.args) {
    if (Object.hasOwn(args, argument.name)) fields[argument.name] = args[argument.name];
    else if (argument.default !== undefined) fields[argument.name] = argument.default;
  }
  return fields;
}

/** A write sends its one argument as the attribute's value. */
function writeValueOf(command: CommandDefinition, args: CommandArgs): Record<string, unknown> {
  const [argument] = command.args;
  return { value: argument ? args[argument.name] : null };
}

/** The executable form of a manifest command, or undefined when it has no effect (or the value is not the profile's). */
export function executableOf(profile: ProfileDefinition, command: CommandDefinition): ExecutableCommand | undefined {
  const effect = command.effect;
  const value = effect && profile.values.find((candidate) => candidate.key === effect.value);
  const source = value?.sources[0];
  if (!effect || !source) return undefined;
  const implies = effect.implies;
  return {
    kind: command.kind,
    stateKey: stateKeyOfSource(source),
    ...requestedOf(effect.requested),
    ...(implies
      ? {
          implies: {
            stateKey: stateKeyOfSource(implies.source),
            value: (args: CommandArgs) => (args[implies.positiveArg] as number) > 0,
          },
        }
      : {}),
    also: effect.also ?? [],
    payload: (args) => (command.kind === 'invoke' ? fieldsOf(command, args) : writeValueOf(command, args)),
    timed: command.timed === true,
  };
}

export function executableCommand(profileKey: string, commandId: string): ExecutableCommand | undefined {
  if (!isProfileKey(profileKey)) return undefined;
  const profile = profileDefinition(profileKey);
  const command = profile.commands.find((candidate) => candidate.id === commandId);
  return command ? executableOf(profile, command) : undefined;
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
      if (argument.type !== 'number' && !Number.isInteger(value)) return null;
      if (argument.type === 'enum' && !argument.options?.some((option) => option.value === value)) return null;
      if (argument.min !== undefined && value < argument.min) return null;
      if (argument.max !== undefined && value > argument.max) return null;
    }
    parsed[argument.name] = value;
  }
  return parsed;
}
