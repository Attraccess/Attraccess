// The checks before anything is sent, in their fixed order. Each refuses with its own reason; nothing is stored.
import type { ConnectionStatus } from '../client/connection';
import {
  featureNames,
  profileDefinition,
  isProfileKey,
  requiresConfirmation,
  type CommandArgs,
  type CommandConfirmation,
  type CommandDefinition,
  type CommandOrigin,
  type CommandRefusalReason,
  type ProfileKey,
} from '../../shared/profiles';
import type { HealthState, StateEntryView } from '../../shared/devices';
import { factsOf, type LiveNode, type SidecarEndpoint } from '../devices/live.service';
import { BRIDGED_REACHABLE_STATE_KEY, reachableFrom, stateKeyOf } from '../profiles/capabilities';
import { argumentAvailability, offeredByDevice, wireIdOf } from '../profiles/commands';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles, type ProfileMatch } from '../profiles/matching';
import { canonicalJson } from './canonical';
import { executableCommand, parseArgs, type ExecutableCommand } from './executable';
import { asRefusal } from './node-reader';
import { CommandRefusedError } from './refusal';
import type { MatterCommandRegistry } from './registry';

export type CommandRequest = {
  nodeId: string;
  endpointId: number;
  profileKey: string;
  profileCommandId: string;
  args?: unknown;
  confirmed: boolean;
  origin: CommandOrigin;
};

/** Everything a validated command needs to be remembered and sent. */
export type CommandTarget = {
  live: LiveNode;
  endpoint: SidecarEndpoint;
  profileKey: ProfileKey;
  profileCommandId: string;
  /** The arguments as sent: clamped or moved to the device's steps. */
  args: CommandArgs;
  /** The arguments as requested (parsed, before fitting): a repeat of the command ID is compared with these. */
  requestArgs: CommandArgs;
  /** The names of the arguments the device takes: only these are sent with their default when not given. */
  offeredArguments: ReadonlySet<string>;
  clusterId: number;
  commandId: number;
  executable: ExecutableCommand;
  requestedValue: unknown;
  /** How long the device may take to answer (the profile's own, for a sleepy lock), never a reason to retry. */
  timeoutMs: number | null;
};

export type ValidationDeps = {
  registry: Pick<MatterCommandRegistry, 'pending'>;
  connection: () => ConnectionStatus;
  /** The node as the sidecar has it now; throws the refusal reason it cannot be read with. */
  node: (nodeId: string) => Promise<LiveNode>;
  /** The endpoint's values; a read that fails as an HTTP error is refused (nothing was sent). */
  states: (live: LiveNode, endpointId: number) => Promise<StateEntryView[]>;
};

const UNREACHABLE: ReadonlySet<HealthState> = new Set(['unreachable', 'unknown']);

export const FAULTED_MESSAGE =
  'The device reports a fault (a lock is jammed) and takes no commands until it is cleared at the device.';

const refuse = (reason: CommandRefusalReason, message: string): never => {
  throw new CommandRefusedError(reason, message);
};

/** The node and endpoint, or the refusal that says which is unknown. */
export async function findTarget(
  deps: Pick<ValidationDeps, 'connection' | 'node'>,
  nodeId: string,
  endpointId: number,
): Promise<{ live: LiveNode; endpoint: SidecarEndpoint }> {
  // Without the sidecar nothing about the device can be known: that refusal comes first.
  assertConnected(deps.connection());
  const live = await deps.node(nodeId);
  const endpoint = live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
  if (!endpoint) return refuse('unknown_endpoint', 'There is no such endpoint.');
  return { live, endpoint };
}

export const IN_FLIGHT_MESSAGE = 'Another command for this part has not finished yet.';

/** True when a command of this endpoint that changes one of `stateKeys` has no result yet. */
export function commandInFlight(
  registry: Pick<MatterCommandRegistry, 'pending'>,
  nodeId: string,
  endpointId: number,
  stateKeys: readonly string[],
): boolean {
  return registry
    .pending(nodeId, endpointId)
    .some((command) => command.stateKeys.some((key) => stateKeys.includes(key)));
}

/** The state keys the command changes, the confirming one first; none when nothing on the device confirms it. */
export const stateKeysFor = (executable: ExecutableCommand): string[] => {
  if (executable.stateKey === null) return [];
  return executable.implies ? [executable.stateKey, executable.implies.stateKey] : [executable.stateKey];
};

function matchCommand(request: CommandRequest, endpoint: SidecarEndpoint) {
  const matches = matchProfiles(matchInputOf(endpoint));
  const match = matches.find((candidate) => candidate.definition.key === request.profileKey);
  const command = isProfileKey(request.profileKey)
    ? profileDefinition(request.profileKey).commands.find((candidate) => candidate.id === request.profileCommandId)
    : undefined;
  const featureMap = command ? match?.servers.get(command.cluster)?.featureMap : undefined;
  const features =
    command && featureMap !== undefined && featureMap !== null ? featureNames(command.cluster, featureMap) : null;
  const executable = executableCommand(request.profileKey, request.profileCommandId, features);
  if (!match || !command || !executable) {
    return refuse('unknown_command', 'This part has no such command.');
  }
  return { match, command, executable };
}

function assertHealthy(state: HealthState, bridgedReachable: boolean | null): void {
  // A fault (a jammed lock) is its own state: the device answers, it just cannot act until it is cleared.
  if (state === 'faulted') refuse('device_faulted', FAULTED_MESSAGE);
  if (UNREACHABLE.has(state)) refuse('device_unreachable', 'The device is not reachable.');
  // Only a reported `false` blocks: a bridge that never reports Reachable leaves it unknown.
  if (bridgedReachable === false) refuse('device_unreachable', 'The bridge reports the device as not reachable.');
  if (state === 'stale') refuse('device_stale', 'The device has not reported for longer than expected.');
}

/** An incompatible sidecar (an older release without this plugin's operations) is refused as such, not as absent. */
function assertConnected(status: ConnectionStatus): void {
  if (status.state === 'degraded' && status.reason === 'incompatible') {
    refuse('sidecar_incompatible', 'The Matter sidecar does not match this plugin version. Update the sidecar.');
  }
  if (status.state !== 'connected') refuse('sidecar_unavailable', 'The Matter sidecar is not connected.');
}

function assertSidecar(status: ConnectionStatus): void {
  assertConnected(status);
  const commands = status.capabilities?.capabilities.find((entry) => entry.family === 'commands');
  if (!commands?.available) refuse('sidecar_incompatible', 'This Matter sidecar cannot execute commands.');
}

/** A reachable value of the bridged endpoint, as it is now. */
function bridgedReachable(endpoint: SidecarEndpoint, states: StateEntryView[]): boolean | null {
  const entry = states.find((candidate) => candidate.stateKey === BRIDGED_REACHABLE_STATE_KEY);
  return reachableFrom(entry?.reported.value) ?? endpoint.bridged?.reachable ?? null;
}

function requestedValueOf(executable: ExecutableCommand, args: CommandArgs, states: StateEntryView[]): unknown {
  if (!executable.needsCurrent || executable.stateKey === null) return executable.requestedValue(args, undefined);
  const entry = states.find((candidate) => candidate.stateKey === executable.stateKey);
  const value = entry?.reported.value;
  if (entry?.freshness !== 'fresh' || typeof value !== 'boolean') {
    return refuse('state_unknown', 'The current state is not known, so Toggle cannot say what it requests.');
  }
  return executable.requestedValue(args, value);
}

export async function validateCommand(deps: ValidationDeps, request: CommandRequest): Promise<CommandTarget> {
  const { live, endpoint } = await findTarget(deps, request.nodeId, request.endpointId);
  const { match, command, executable } = matchCommand(request, endpoint);

  const parsed = parseArgs(command, request.args);
  if (!parsed) return refuse('invalid_arguments', 'The arguments do not match the command.');
  // The device's own clusters only: reachability is checked on its own, with its own reasons.
  if (!offeredByDevice(command, match.servers)) {
    return refuse('unsupported_feature', 'The device does not offer this command.');
  }

  const states = await asRefusal(() => deps.states(live, endpoint.endpointId));
  const status = deps.connection();
  assertHealthy(live.health?.state ?? 'unknown', bridgedReachable(endpoint, states));
  assertSidecar(status);
  const read = readingsOf(match, states);
  const { args, offered } = fitArguments(command, parsed, match, read);
  refuseByValue(command, read);

  if (request.origin === 'direct' && !request.confirmed && requiresConfirmation(command, args)) {
    return refuse('confirmation_required', CONFIRMATION_MESSAGE[command.confirmation ?? 'power-on']);
  }
  if (commandInFlight(deps.registry, request.nodeId, request.endpointId, stateKeysFor(executable))) {
    return refuse('command_in_flight', IN_FLIGHT_MESSAGE);
  }

  return {
    live,
    endpoint,
    profileKey: match.definition.key,
    profileCommandId: command.id,
    args,
    requestArgs: parsed,
    offeredArguments: offered,
    clusterId: match.servers.get(command.cluster)?.clusterId as number,
    commandId: wireIdOf(command),
    executable,
    requestedValue: requestedValueOf(executable, args, states),
    timeoutMs: match.definition.commandTimeoutMs ?? null,
  };
}

const CONFIRMATION_MESSAGE: Record<CommandConfirmation, string> = {
  'power-on': 'Switching power on needs "confirm": true.',
  unlock: 'Unlocking a door needs "confirm": true.',
  unbolt: 'Unbolting a door needs "confirm": true.',
};

/** The raw value of a value of the matched profile, as the device reports it now. */
function readingsOf(match: ProfileMatch, states: readonly StateEntryView[]): (valueKey: string) => unknown {
  const byKey = new Map(states.map((entry) => [entry.stateKey, entry]));
  return (valueKey) => {
    const source = match.values.find((value) => value.definition.key === valueKey)?.source;
    const entry = source ? byKey.get(stateKeyOf(source)) : undefined;
    return entry && entry.reported.observedAt !== null ? entry.reported.value : undefined;
  };
}

/**
 * The arguments as this device takes them: one it does not offer (a valve level without the `level` feature) or a
 * choice it does not support (a fan mode outside its sequence) is refused; a value outside the range the device
 * reports (a light's physical colour temperature range) is clamped to it, and one between the device's steps (a valve
 * level with LevelStep) is moved to the nearest step, as the manifest asks. `offered`: the arguments the device takes,
 * the only ones sent with their default when not given.
 */
function fitArguments(
  command: CommandDefinition,
  args: CommandArgs,
  match: ProfileMatch,
  read: (valueKey: string) => unknown,
): { args: CommandArgs; offered: ReadonlySet<string> } {
  const fitted: CommandArgs = { ...args };
  const taken = new Set<string>();
  for (const argument of command.args) {
    const value = fitted[argument.name];
    const offered = argumentAvailability(argument, command, match.servers, read, match.definition);
    if (offered.available) taken.add(argument.name);
    if (value === undefined) continue;
    if (!offered.available) refuse('invalid_arguments', `The device does not take "${argument.name}".`);
    if (typeof value !== 'number') continue;
    if (offered.options && !offered.options.includes(value)) {
      refuse('invalid_arguments', `The device does not support this "${argument.name}".`);
    }
    if (argument.constraintsFrom?.min && offered.min !== null) fitted[argument.name] = Math.max(offered.min, value);
    if (argument.constraintsFrom?.max && offered.max !== null) {
      fitted[argument.name] = Math.min(offered.max, fitted[argument.name] as number);
    }
    if (argument.constraintsFrom?.step && offered.step !== null && offered.step > 1) {
      fitted[argument.name] = onStep(fitted[argument.name] as number, offered.step, argument.max ?? null);
    }
  }
  return { args: fitted, offered: taken };
}

/**
 * A value on the device's steps (a valve's LevelStep 30: 30, 60, 90 and the maximum 100), the nearest one; the maximum
 * is always allowed, and a tie goes up. A device refuses a level between its steps.
 */
export function onStep(value: number, step: number, max: number | null): number {
  if (value === max) return value;
  const lower = Math.max(step, Math.floor(value / step) * step);
  const upper = Math.max(step, Math.ceil(value / step) * step);
  const candidates = [lower, upper, ...(max === null ? [] : [max])].filter(
    (candidate) => max === null || candidate <= max,
  );
  if (candidates.length === 0) return max as number;
  return candidates.reduce((best, candidate) => {
    const distance = Math.abs(candidate - value);
    const bestDistance = Math.abs(best - value);
    return distance < bestDistance || (distance === bestDistance && candidate > best) ? candidate : best;
  });
}

/** What a refusal by a value of the profile says; a rule without its own text gets the generic one. */
const REFUSED_BY_VALUE_MESSAGE: Partial<Record<CommandRefusalReason, string>> = {
  pin_required:
    'The lock requires a PIN for remote operation. Attraccess never stores or sends PINs: turn the requirement off ' +
    "in the lock's own app to operate it from Attraccess.",
};
const REFUSED_BY_VALUE_FALLBACK = "The device's current settings do not allow this command remotely.";

/** A value of the profile that makes the device refuse the command remotely (a lock that requires a PIN). */
function refuseByValue(command: CommandDefinition, read: (valueKey: string) => unknown): void {
  const rule = command.refusedWhen;
  if (!rule || canonicalJson(read(rule.value)) !== canonicalJson(rule.equals)) return;
  refuse(rule.reason, REFUSED_BY_VALUE_MESSAGE[rule.reason] ?? REFUSED_BY_VALUE_FALLBACK);
}

/** The facts of the device a command is for, for its audit entries. */
export const commandDevice = (target: CommandTarget) => factsOf(target.live.node, target.endpoint.endpointId);
