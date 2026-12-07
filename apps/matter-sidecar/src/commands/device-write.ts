import type { ClientNode, Endpoint } from '@matter/main';
import { NodeConnectionState, type ClientNodeInteraction } from '@matter/main/node';
import { Write, type ClientWrite } from '@matter/main/protocol';
import { Status, TlvOfModel } from '@matter/main/types';
import { answerOfError, type InvokeAnswer, type PreparedInvoke } from './device-invoke';
import { statusName } from './status';

type AttributeModel = Parameters<typeof TlvOfModel>[0] & { id: number };
type AttributeCluster = { id: number; attributes?: Record<string, AttributeModel | undefined> };
export type WriteTarget = {
  endpointId: number;
  clusterId: number;
  attributeId: number;
  value: unknown;
  /** Forces a timed interaction. matter.js already times an attribute whose definition requires it. */
  timed?: boolean;
};

function attributeOn(endpoint: Endpoint, clusterId: number, attributeId: number) {
  const supported = endpoint.behaviors.supported as Record<string, { cluster?: AttributeCluster }>;
  for (const behavior of Object.values(supported)) {
    const cluster = behavior.cluster;
    if (cluster?.id !== clusterId) continue;
    const attribute = Object.values(cluster.attributes ?? {}).find((candidate) => candidate?.id === attributeId);
    if (attribute) return { cluster, attribute };
  }
  return null;
}

/**
 * Builds the attribute write, or null when it provably cannot be sent: no live session to the node, no such endpoint,
 * cluster or attribute, or a value that does not fit the attribute's type. Nothing reaches the device before the
 * returned function is called. Whether the attribute is writable is the device's answer (`UNSUPPORTED_WRITE`).
 */
export function prepareWrite(peer: ClientNode, target: WriteTarget): PreparedInvoke | null {
  if (peer.lifecycle.connectionState !== NodeConnectionState.Connected) return null;
  if (!peer.endpoints.has(target.endpointId)) return null;
  const endpoint = peer.endpoints.for(target.endpointId);
  const found = attributeOn(endpoint, target.clusterId, target.attributeId);
  if (!found) return null;
  let request: ClientWrite;
  try {
    TlvOfModel(found.attribute).validate(target.value);
    request = Write(
      { ...(target.timed ? { timed: true } : {}) },
      Write.Attribute({
        endpoint,
        cluster: found.cluster as never,
        attributes: found.attribute as never,
        value: target.value,
      }),
    );
  } catch {
    // The value does not match the attribute's type.
    return null;
  }
  return (abort) => send(peer, request, abort);
}

async function send(peer: ClientNode, request: ClientWrite, abort: AbortSignal): Promise<InvokeAnswer> {
  try {
    const statuses = await (peer.interaction as ClientNodeInteraction).write({ ...request, abort });
    if (!statuses?.length) return { kind: 'uncertain' };
    // A list written in chunks answers one status per chunk: the first failure is the answer.
    const failure = statuses.find((entry) => entry.status !== Status.Success);
    if (!failure) return { kind: 'accepted' };
    return failure.received ? { kind: 'rejected', status: statusName(failure.status) } : { kind: 'uncertain' };
  } catch (error) {
    return answerOfError(error);
  }
}
