// Command availability of a matched profile. Descriptors only: nothing here sends a command (ATT-1011).
import {
  CLUSTER,
  featureNames,
  type CommandAvailability,
  type CommandDefinition,
  type CommandUnavailableReason,
} from '../../shared/profiles';
import type { ServerClusters } from './matching';

/** What decides availability besides the endpoint itself: the node's lifecycle and health. */
export type NodeCommandContext = { lifecycleState: string; healthState: string | null };

/** A node that is alive: its subscription is up, or it may sleep and is inside its silence window. */
const ALIVE: ReadonlySet<string> = new Set(['reachable', 'sleeping']);

function unavailableReason(
  command: CommandDefinition,
  servers: ServerClusters,
  node: NodeCommandContext,
): CommandUnavailableReason | null {
  const cluster = servers.get(command.cluster);
  const features = featureNames(command.cluster, cluster?.featureMap ?? null);
  if (command.excludedByFeature && features.includes(command.excludedByFeature)) return 'feature_missing';
  if (!cluster?.acceptedCommandIds.includes(command.commandId)) return 'not_accepted';
  if (node.lifecycleState !== 'claimed') return 'not_claimed';
  if (node.healthState === null || !ALIVE.has(node.healthState)) return 'unreachable';
  return null;
}

/**
 * A command is available when the cluster lists it in AcceptedCommandList, no feature makes the device refuse it,
 * the node is claimed and it is reachable or sleeping. Otherwise the first failing rule is the reason.
 */
export function commandAvailability(
  command: CommandDefinition,
  servers: ServerClusters,
  node: NodeCommandContext,
): CommandAvailability {
  const reason = unavailableReason(command, servers, node);
  return {
    id: command.id,
    name: command.name,
    labelKey: command.labelKey,
    clusterId: CLUSTER[command.cluster],
    commandId: command.commandId,
    available: reason === null,
    reason,
  };
}
