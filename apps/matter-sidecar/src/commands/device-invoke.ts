import type { ClientNode, Endpoint } from '@matter/main';
import { NodeConnectionState, type ClientNodeInteraction } from '@matter/main/node';
import { Invoke, type ClientInvoke } from '@matter/main/protocol';
import { ReceivedStatusResponseError, Status } from '@matter/main/types';
import { statusName } from './status';

/**
 * What one invoke told us. `accepted`: the device answered SUCCESS (protocol acceptance, not physical completion).
 * `rejected`: the device answered with an error status. `uncertain`: it may have reached the device and no answer is
 * known.
 */
export type InvokeAnswer = { kind: 'accepted' } | { kind: 'rejected'; status: string } | { kind: 'uncertain' };

type CommandCluster = { id: number; commands?: Record<string, { id: number } | undefined> };
type CommandTarget = {
  endpointId: number;
  clusterId: number;
  commandId: number;
  payload: Record<string, unknown>;
  /** Forces a timed interaction. matter.js already times a command whose definition requires it. */
  timed?: boolean;
};

/** Sends the prepared invoke (or write) once. Never rejects and never retries. */
export type PreparedInvoke = (abort: AbortSignal) => Promise<InvokeAnswer>;

function commandOn(endpoint: Endpoint, clusterId: number, commandId: number) {
  const supported = endpoint.behaviors.supported as Record<string, { cluster?: CommandCluster }>;
  for (const behavior of Object.values(supported)) {
    const cluster = behavior.cluster;
    if (cluster?.id !== clusterId) continue;
    const name = Object.entries(cluster.commands ?? {}).find(([, command]) => command?.id === commandId)?.[0];
    if (name) return { cluster, name };
  }
  return null;
}

/**
 * Builds the invoke, or null when it provably cannot be sent: no live session to the node, or the node has no such
 * endpoint or command, or the payload does not fit the command. Nothing reaches the device before the returned
 * function is called.
 */
export function prepareInvoke(peer: ClientNode, target: CommandTarget): PreparedInvoke | null {
  if (peer.lifecycle.connectionState !== NodeConnectionState.Connected) return null;
  if (!peer.endpoints.has(target.endpointId)) return null;
  const endpoint = peer.endpoints.for(target.endpointId);
  const command = commandOn(endpoint, target.clusterId, target.commandId);
  if (!command) return null;
  let request: ClientInvoke;
  try {
    const fields = Object.keys(target.payload).length > 0 ? target.payload : undefined;
    request = Invoke({
      commands: [
        Invoke.ConcreteCommandRequest({
          endpoint,
          cluster: command.cluster as never,
          command: command.name as never,
          ...(fields ? { fields: fields as never } : {}),
        }),
      ],
      ...(target.timed ? { timed: true } : {}),
    });
  } catch {
    // The payload does not match the command's schema.
    return null;
  }
  return (abort) => send(peer, request, abort);
}

async function send(peer: ClientNode, request: ClientInvoke, abort: AbortSignal): Promise<InvokeAnswer> {
  try {
    // Never batched with other commands: the answer, or the lack of one, belongs to this command alone.
    const invoke = (peer.interaction as ClientNodeInteraction).invoke({ ...request, batchDuration: false, abort });
    for await (const chunk of invoke) {
      for (const entry of chunk) {
        if (entry.kind === 'cmd-response') return { kind: 'accepted' };
        if (entry.status === Status.Success) return { kind: 'accepted' };
        // A status matter.js made up (no response arrived) says nothing about the device.
        return entry.received ? { kind: 'rejected', status: statusName(entry.status) } : { kind: 'uncertain' };
      }
    }
    return { kind: 'uncertain' };
  } catch (error) {
    return answerOfError(error);
  }
}

/** A status the device sent is its rejection. Anything else may have happened after the request left: unknown. */
export function answerOfError(error: unknown): InvokeAnswer {
  if (error instanceof ReceivedStatusResponseError) return { kind: 'rejected', status: statusName(error.code) };
  return { kind: 'uncertain' };
}
