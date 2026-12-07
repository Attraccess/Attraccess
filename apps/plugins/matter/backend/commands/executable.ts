// How each catalogue command maps to the wire and to the state it changes, derived from the manifest (`effect`): no
// per-device-type code. A command without an effect cannot be executed: nothing could confirm it. One whose effect
// needs features the device lacks is sent, but nothing confirms it: it ends unconfirmed once accepted.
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
  /**
   * The state key whose report confirms the command; null when nothing on this device can (its effect needs features
   * the device lacks): the command then ends `unconfirmed` once the device accepted it.
   */
  stateKey: string | null;
  /** A second state key the command changes. */
  implies?: { stateKey: string; value: (args: CommandArgs) => unknown };
  /** The requested value; `current` is the fresh value of the state key, only read when `needsCurrent`. */
  requestedValue: (args: CommandArgs, current: unknown) => unknown;
  needsCurrent?: boolean;
  /** Other reported values that also confirm the command. */
  also: readonly WireValue[];
  /** Reported values that mean the device is still on its way: at the end of the window they leave it unconfirmed. */
  pending: readonly WireValue[];
  /**
   * The invoke's fields, or for a write the value written (under `value`). An argument not given is sent with its
   * default only when the device takes it (`offered`, its argument names): a valve without the level feature gets no
   * target level.
   */
  payload: (args: CommandArgs, offered: ReadonlySet<string>) => Record<string, unknown>;
  /** Sent as a timed interaction. */
  timed: boolean;
};

function requestedOf(requested: RequestedValue): Pick<ExecutableCommand, 'requestedValue' | 'needsCurrent'> {
  if ('const' in requested) return { requestedValue: () => requested.const };
  if ('arg' in requested) return { requestedValue: (args) => args[requested.arg] };
  return { requestedValue: (_args, current) => !current, needsCurrent: true };
}

/**
 * The declared arguments as the invoke's fields: given ones, else the default of one the device takes; constant fields
 * first.
 */
function fieldsOf(
  command: CommandDefinition,
  args: CommandArgs,
  offered: ReadonlySet<string>,
): Record<string, unknown> {
  const fields: Record<string, unknown> = command.kind === 'invoke' ? { ...(command.fields ?? {}) } : {};
  for (const argument of command.args) {
    if (Object.hasOwn(args, argument.name)) fields[argument.name] = args[argument.name];
    else if (argument.default !== undefined && offered.has(argument.name)) fields[argument.name] = argument.default;
  }
  return fields;
}

/** A write sends its one argument as the attribute's value. */
function writeValueOf(command: CommandDefinition, args: CommandArgs): Record<string, unknown> {
  const [argument] = command.args;
  return { value: argument ? args[argument.name] : null };
}

/**
 * The executable form of a manifest command, or undefined when it has no effect (or the value is not the profile's).
 * `features`: the feature names of the command's cluster on the device, null when it did not say (rules nothing out).
 */
export function executableOf(
  profile: ProfileDefinition,
  command: CommandDefinition,
  features: readonly string[] | null = null,
): ExecutableCommand | undefined {
  const effect = command.effect;
  const value = effect && profile.values.find((candidate) => candidate.key === effect.value);
  const source = value?.sources[0];
  if (!effect || !source) return undefined;
  const common = {
    kind: command.kind,
    payload: (args: CommandArgs, offered: ReadonlySet<string>) =>
      command.kind === 'invoke' ? fieldsOf(command, args, offered) : writeValueOf(command, args),
    timed: command.timed === true,
  };
  const confirmable =
    !effect.requiresFeatures || features === null || effect.requiresFeatures.every((name) => features.includes(name));
  if (!confirmable) return { ...common, stateKey: null, requestedValue: () => null, also: [], pending: [] };
  const implies = effect.implies;
  return {
    ...common,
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
    pending: effect.pending ?? [],
  };
}

export function executableCommand(
  profileKey: string,
  commandId: string,
  features: readonly string[] | null = null,
): ExecutableCommand | undefined {
  if (!isProfileKey(profileKey)) return undefined;
  const profile = profileDefinition(profileKey);
  const command = profile.commands.find((candidate) => candidate.id === commandId);
  return command ? executableOf(profile, command, features) : undefined;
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
