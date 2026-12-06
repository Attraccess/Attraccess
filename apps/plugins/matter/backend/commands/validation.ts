// The checks before anything is sent, in their fixed order. Each refuses with its own reason; nothing is stored.
import type { ConnectionStatus } from '../client/connection';
import {
  profileDefinition,
  isProfileKey,
  requiresConfirmation,
  type CommandArgs,
  type CommandOrigin,
  type CommandRefusalReason,
  type ProfileKey,
} from '../../shared/profiles';
import type { HealthState, StateEntryView } from '../../shared/devices';
import { factsOf, type LiveNode, type SidecarEndpoint } from '../devices/live.service';
import { BRIDGED_REACHABLE_STATE_KEY, reachableFrom } from '../profiles/capabilities';
import { commandAvailability } from '../profiles/commands';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { executableCommand, parseArgs, type ExecutableCommand } from './executable';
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
  args: CommandArgs;
  clusterId: number;
  commandId: number;
  executable: ExecutableCommand;
  requestedValue: unknown;
};

export type ValidationDeps = {
  registry: Pick<MatterCommandRegistry, 'pending'>;
  connection: () => ConnectionStatus;
  /** The node as the sidecar has it now; throws the refusal reason it cannot be read with. */
  node: (nodeId: string) => Promise<LiveNode>;
  states: (live: LiveNode, endpointId: number) => Promise<StateEntryView[]>;
};

const UNREACHABLE: ReadonlySet<HealthState> = new Set(['unreachable', 'faulted', 'unknown']);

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
  if (deps.connection().state !== 'connected') refuse('sidecar_unavailable', 'The Matter sidecar is not connected.');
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

export const stateKeysFor = (executable: ExecutableCommand): string[] =>
  executable.implies ? [executable.stateKey, executable.implies.stateKey] : [executable.stateKey];

function matchCommand(request: CommandRequest, endpoint: SidecarEndpoint) {
  const matches = matchProfiles(matchInputOf(endpoint));
  const match = matches.find((candidate) => candidate.definition.key === request.profileKey);
  const command = isProfileKey(request.profileKey)
    ? profileDefinition(request.profileKey).commands.find((candidate) => candidate.id === request.profileCommandId)
    : undefined;
  const executable = executableCommand(request.profileKey, request.profileCommandId);
  if (!match || !command || !executable) {
    return refuse('unknown_command', 'This part has no such command.');
  }
  return { match, command, executable };
}

function assertHealthy(state: HealthState, bridgedReachable: boolean | null): void {
  if (UNREACHABLE.has(state)) refuse('device_unreachable', 'The device is not reachable.');
  // Only a reported `false` blocks: a bridge that never reports Reachable leaves it unknown.
  if (bridgedReachable === false) refuse('device_unreachable', 'The bridge reports the device as not reachable.');
  if (state === 'stale') refuse('device_stale', 'The device has not reported for longer than expected.');
}

function assertSidecar(status: ConnectionStatus): void {
  if (status.state !== 'connected') refuse('sidecar_unavailable', 'The Matter sidecar is not connected.');
  const commands = status.capabilities?.capabilities.find((entry) => entry.family === 'commands');
  if (!commands?.available) refuse('sidecar_incompatible', 'This Matter sidecar cannot execute commands.');
}

/** A reachable value of the bridged endpoint, as it is now. */
function bridgedReachable(endpoint: SidecarEndpoint, states: StateEntryView[]): boolean | null {
  const entry = states.find((candidate) => candidate.stateKey === BRIDGED_REACHABLE_STATE_KEY);
  return reachableFrom(entry?.reported.value) ?? endpoint.bridged?.reachable ?? null;
}

function requestedValueOf(executable: ExecutableCommand, args: CommandArgs, states: StateEntryView[]): unknown {
  if (!executable.needsCurrent) return executable.requestedValue(args, undefined);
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

  const args = parseArgs(command, request.args);
  if (!args) return refuse('invalid_arguments', 'The arguments do not match the command.');
  // The device's own clusters only: reachability is checked on its own, with its own reasons.
  const supported = commandAvailability(command, match.servers, { healthState: 'reachable' });
  if (!supported.available) return refuse('unsupported_feature', 'The device does not offer this command.');

  const states = await deps.states(live, endpoint.endpointId);
  const status = deps.connection();
  assertHealthy(live.health?.state ?? 'unknown', bridgedReachable(endpoint, states));
  assertSidecar(status);

  if (request.origin === 'direct' && !request.confirmed && requiresConfirmation(command, args)) {
    return refuse('confirmation_required', 'Switching power on needs "confirm": true.');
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
    clusterId: match.servers.get(command.cluster)?.clusterId as number,
    commandId: command.commandId,
    executable,
    requestedValue: requestedValueOf(executable, args, states),
  };
}

/** The facts of the device a command is for, for its audit entries. */
export const commandDevice = (target: CommandTarget) => factsOf(target.live.node, target.endpoint.endpointId);
