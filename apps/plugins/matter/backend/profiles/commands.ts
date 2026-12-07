// Command availability of a matched profile, from the manifest: features, the device's accepted commands (or its
// attribute list for a write), the node's reachability, and per argument the bounds and choices the device reports.
// Descriptors only: `backend/commands` executes them.
import {
  ATTRIBUTE,
  CLUSTER,
  CONVERTERS,
  featureNames,
  type ArgumentAvailability,
  type CommandArgument,
  type CommandAvailability,
  type CommandDefinition,
  type CommandUnavailableReason,
  type Converter,
  type ProfileDefinition,
} from '../../shared/profiles';
import type { ServerClusters } from './matching';

/**
 * What decides availability besides the endpoint's clusters: the node's health, and for a bridged
 * endpoint its own Reachable attribute (`false` when the bridge reports the device behind it unreachable).
 */
export type NodeCommandContext = {
  healthState: string | null;
  endpointReachable?: boolean | null;
};

/** The raw wire value of another value of the profile, by value key: `undefined` when never reported. */
export type RawReading = (valueKey: string) => unknown;

/** A node that is alive: its subscription is up, or it may sleep and is inside its silence window. */
const ALIVE: ReadonlySet<string> = new Set(['reachable', 'sleeping']);

const attributeIdOf = (source: { cluster: string; attribute: string }): number =>
  (ATTRIBUTE as Record<string, Record<string, number>>)[source.cluster][source.attribute];

/** The command ID of an invoke, or the attribute ID a write targets. */
export const wireIdOf = (command: CommandDefinition): number =>
  command.kind === 'invoke' ? command.commandId : attributeIdOf(command.write);

/** Whether the device offers the command at all: its features allow it and it accepts it (or lists the attribute). */
function featureReason(command: CommandDefinition, servers: ServerClusters): CommandUnavailableReason | null {
  const cluster = servers.get(command.cluster);
  const features = featureNames(command.cluster, cluster?.featureMap ?? null);
  if (command.excludedByFeature && features.includes(command.excludedByFeature)) return 'feature_missing';
  // A null feature map rules nothing out: the device did not say.
  if (command.requiresFeatures && cluster && cluster.featureMap !== null) {
    if (!command.requiresFeatures.every((feature) => features.includes(feature))) return 'feature_missing';
  }
  if (command.kind === 'writeAttribute') {
    const attributeId = attributeIdOf(command.write);
    const listed =
      cluster !== undefined && (cluster.attributeIds.length === 0 || cluster.attributeIds.includes(attributeId));
    return listed ? null : 'not_accepted';
  }
  return cluster?.acceptedCommandIds.includes(command.commandId) ? null : 'not_accepted';
}

function unavailableReason(
  command: CommandDefinition,
  servers: ServerClusters,
  node: NodeCommandContext,
): CommandUnavailableReason | null {
  const reason = featureReason(command, servers);
  if (reason) return reason;
  // A device fault (a jammed lock) is its own reason: the device answers, it just cannot act now.
  if (node.healthState === 'faulted') return 'faulted';
  if (node.healthState === null || !ALIVE.has(node.healthState)) return 'unreachable';
  if (node.endpointReachable === false) return 'unreachable';
  return null;
}

const wireNumber = (raw: unknown): number | null => (typeof raw === 'number' && Number.isFinite(raw) ? raw : null);

/** The wire choices an `enum` argument offers on this device (a fan's modes by its mode sequence); null: all. */
function optionsOf(
  argument: CommandArgument,
  profile: ProfileDefinition | undefined,
  read: RawReading,
): number[] | null {
  const all = argument.options?.map((option) => option.value) ?? null;
  const from = argument.constraintsFrom?.options;
  if (!all || !from) return all;
  const name = profile?.values.find((value) => value.key === from)?.converter;
  const convert = name ? (CONVERTERS[name] as Converter) : undefined;
  const allowed = convert?.kind === 'options' ? convert.options(read(from)) : null;
  return allowed ? all.filter((value) => allowed.includes(value)) : all;
}

/** One argument as this device offers it. */
export function argumentAvailability(
  argument: CommandArgument,
  command: CommandDefinition,
  servers: ServerClusters,
  read: RawReading,
  profile?: ProfileDefinition,
): ArgumentAvailability {
  const cluster = servers.get(command.cluster);
  const features = featureNames(command.cluster, cluster?.featureMap ?? null);
  const available =
    !argument.requiresFeatures ||
    cluster?.featureMap === null ||
    argument.requiresFeatures.every((feature) => features.includes(feature));
  const bound = (key: string | undefined, fallback: number | undefined) =>
    (key ? wireNumber(read(key)) : null) ?? fallback ?? null;
  const from = argument.constraintsFrom;
  // A device step of 0 or below is meaningless: the static step stays.
  const step = bound(from?.step, argument.step);
  return {
    name: argument.name,
    available,
    min: bound(from?.min, argument.min),
    max: bound(from?.max, argument.max),
    step: step !== null && step > 0 ? step : (argument.step ?? null),
    options: optionsOf(argument, profile, read),
  };
}

/**
 * A command is available when its features allow it, the cluster lists it in AcceptedCommandList (a write: lists the
 * attribute), the node is reachable or sleeping, and a bridged endpoint is not reported unreachable. Otherwise the
 * first failing rule is the reason.
 */
export function commandAvailability(
  command: CommandDefinition,
  servers: ServerClusters,
  node: NodeCommandContext,
  profile?: ProfileDefinition,
  read: RawReading = () => undefined,
): CommandAvailability {
  const reason = unavailableReason(command, servers, node);
  return {
    id: command.id,
    name: command.name,
    labelKey: command.labelKey,
    kind: command.kind,
    clusterId: CLUSTER[command.cluster],
    commandId: wireIdOf(command),
    available: reason === null,
    reason,
    arguments: command.args.map((argument) => argumentAvailability(argument, command, servers, read, profile)),
  };
}

/** Whether the device offers the command, without looking at its reachability (validation checks that apart). */
export const offeredByDevice = (command: CommandDefinition, servers: ServerClusters): boolean =>
  featureReason(command, servers) === null;
