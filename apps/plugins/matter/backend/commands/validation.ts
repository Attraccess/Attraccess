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
import type { HealthState, MatterEndpoint, MatterNode, MatterNodeHealth } from '../devices/entities';
import type { StateEntryView } from '../devices/state-machine';
import type { MatterTables } from '../plugin-storage/access';
import { BRIDGED_REACHABLE_STATE_KEY } from '../profiles/capabilities';
import { commandAvailability } from '../profiles/commands';
import { matchInputOf, reachableOfRow } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { pendingCommands } from './ledger';
import { executableCommand, parseArgs, stateKeysOf, type ExecutableCommand } from './executable';
import { CommandRefusedError } from './refusal';

export type CommandRequest = {
  endpointRef: string;
  profileKey: string;
  profileCommandId: string;
  args?: unknown;
  confirmed: boolean;
  origin: CommandOrigin;
};

/** Everything a validated command needs to be recorded and sent. */
export type CommandTarget = {
  endpoint: MatterEndpoint;
  node: MatterNode;
  profileKey: ProfileKey;
  profileCommandId: string;
  args: CommandArgs;
  clusterId: number;
  commandId: number;
  executable: ExecutableCommand;
  requestedValue: unknown;
};

export type ValidationDeps = {
  tables: MatterTables;
  connection: () => ConnectionStatus;
  state: (endpointRef: string) => Promise<StateEntryView[]>;
};

const UNREACHABLE: ReadonlySet<HealthState> = new Set(['unreachable', 'faulted', 'detached', 'unknown']);

const refuse = (reason: CommandRefusalReason, message: string): never => {
  throw new CommandRefusedError(reason, message);
};

/** The endpoint and its live node, or the refusal that says which is unknown. */
export async function findTarget(
  tables: MatterTables,
  endpointRef: string,
): Promise<{ endpoint: MatterEndpoint; node: MatterNode }> {
  const endpoint = await tables.endpoints.get(endpointRef);
  if (!endpoint || endpoint.removedAt !== null) return refuse('unknown_endpoint', 'There is no such endpoint.');
  const node = (await tables.nodes.get(endpoint.nodeRef)) as MatterNode | null;
  if (!node || node.removedAt !== null) return refuse('unknown_device', 'There is no such device.');
  return { endpoint, node };
}

/** True when a command of this endpoint that changes one of `stateKeys` has no result yet. */
export async function commandInFlight(
  tables: MatterTables,
  endpointRef: string,
  stateKeys: readonly string[],
): Promise<boolean> {
  const open = await pendingCommands(tables, endpointRef);
  return open.some((command) =>
    stateKeysOf(command.stateKey, command.profileKey, command.profileCommandId).some((key) => stateKeys.includes(key)),
  );
}

export const IN_FLIGHT_MESSAGE = 'Another command for this part has not finished yet.';

function matchCommand(request: CommandRequest, clusters: Parameters<typeof matchInputOf>[1], endpoint: MatterEndpoint) {
  const matches = matchProfiles(matchInputOf(endpoint, clusters));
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

function assertHealthy(health: MatterNodeHealth | null, connected: boolean, bridgedReachable: boolean | null): void {
  const state = (health?.healthState ?? 'unknown') as HealthState;
  // Without the sidecar every node's health is unknown: that is the sidecar's refusal below, not the device's.
  if (UNREACHABLE.has(state) && !(state === 'unknown' && !connected)) {
    refuse('device_unreachable', 'The device is not reachable.');
  }
  // Only a reported `false` blocks: a bridge that never reports Reachable leaves it unknown.
  if (bridgedReachable === false) refuse('device_unreachable', 'The bridge reports the device as not reachable.');
  if (state === 'stale') refuse('device_stale', 'The device has not reported for longer than expected.');
}

function assertSidecar(status: ConnectionStatus): void {
  if (status.state !== 'connected') refuse('sidecar_unavailable', 'The Matter sidecar is not connected.');
  const commands = status.capabilities?.capabilities.find((entry) => entry.family === 'commands');
  if (!commands?.available) refuse('sidecar_incompatible', 'This Matter sidecar cannot execute commands.');
}

async function requestedValueOf(
  executable: ExecutableCommand,
  args: CommandArgs,
  states: () => Promise<StateEntryView[]>,
): Promise<unknown> {
  if (!executable.needsCurrent) return executable.requestedValue(args, undefined);
  const entry = (await states()).find((candidate) => candidate.stateKey === executable.stateKey);
  const value = entry?.reported.value;
  if (entry?.freshness !== 'fresh' || entry.fault || typeof value !== 'boolean') {
    return refuse('state_unknown', 'The current state is not known, so Toggle cannot say what it requests.');
  }
  return executable.requestedValue(args, value);
}

export async function validateCommand(deps: ValidationDeps, request: CommandRequest): Promise<CommandTarget> {
  const { tables } = deps;
  const { endpoint, node } = await findTarget(tables, request.endpointRef);
  const clusters = await tables.endpointClusters.find({ where: { endpointRef: endpoint.id, removedAt: null } });
  const { match, command, executable } = matchCommand(request, clusters, endpoint);

  const args = parseArgs(command, request.args);
  if (!args) return refuse('invalid_arguments', 'The arguments do not match the command.');
  if (node.lifecycleState !== 'claimed') return refuse('not_claimed', 'The device is not claimed.');
  // The device's own clusters only: claim and reachability are checked on their own, with their own reasons.
  const supported = commandAvailability(command, match.servers, {
    lifecycleState: 'claimed',
    healthState: 'reachable',
  });
  if (!supported.available) return refuse('unsupported_feature', 'The device does not offer this command.');

  const health = (await tables.nodeHealth.get(node.id)) as MatterNodeHealth | null;
  const reachableRow = await tables.endpointState.findOne({
    where: { endpointRef: endpoint.id, stateKey: BRIDGED_REACHABLE_STATE_KEY },
  });
  const status = deps.connection();
  assertHealthy(
    health,
    status.state === 'connected',
    reachableOfRow(reachableRow ?? undefined) ?? endpoint.bridgedReachable,
  );
  assertSidecar(status);

  if (request.origin === 'direct' && !request.confirmed && requiresConfirmation(command, args)) {
    return refuse('confirmation_required', 'Switching power on needs "confirm": true.');
  }
  const stateKeys = executable.implies ? [executable.stateKey, executable.implies.stateKey] : [executable.stateKey];
  if (await commandInFlight(tables, endpoint.id, stateKeys)) return refuse('command_in_flight', IN_FLIGHT_MESSAGE);
  const requestedValue = await requestedValueOf(executable, args, () => deps.state(endpoint.id));

  return {
    endpoint,
    node,
    profileKey: match.definition.key,
    profileCommandId: command.id,
    args,
    clusterId: match.servers.get(command.cluster)?.clusterId as number,
    commandId: command.commandId,
    executable,
    requestedValue,
  };
}
