import {
  DEFAULT_REQUEST_DEADLINE_MS,
  type AttributeReadResult,
  type DeviceStatePayload,
} from '@attraccess/matter-contract';
import type { ClientNode, Endpoint } from '@matter/main';
import { NodeConnectionState } from '@matter/main/node';
import { Read } from '@matter/main/protocol';
import { ApiError } from '../api-error';
import { deviceFactsOf } from '../inventory/facts';
import { isStepTimeout, withTimeout } from '../nodes/peers';
import { toJsonValue } from './normalize';
import { isProfileAttribute } from './profile';

/** Time kept back from the caller's deadline, so the read answers with `timeout` before the request itself expires. */
const DEADLINE_MARGIN_MS = 500;

export type AttributeReadInput = {
  endpointId: number;
  attributes: { clusterId: number; attributeId: number }[];
  deadlineMs?: number;
};
export type AttributeReadTarget = { peer: ClientNode; fabricId: string; nodeId: string };

type AttributeCluster = { id: number; attributes?: Record<string, { id: number } | undefined> };

/** The read selector of one attribute, or null when the endpoint does not have it. */
function selectorOf(endpoint: Endpoint, address: { clusterId: number; attributeId: number }) {
  const supported = endpoint.behaviors.supported as Record<string, { cluster?: AttributeCluster }>;
  for (const behavior of Object.values(supported)) {
    const cluster = behavior.cluster;
    if (cluster?.id !== address.clusterId) continue;
    const name = Object.entries(cluster.attributes ?? {}).find(([, entry]) => entry?.id === address.attributeId)?.[0];
    if (name) return Read.Attribute({ endpoint, cluster: cluster as never, attributes: name as never });
  }
  return null;
}

/**
 * Reads attributes from the device itself (never from the subscription cache), answers with their values and publishes
 * each as a `device.state` event with `source: 'read'`. Only the profile attributes the sidecar exposes can be read.
 * Non-physical: nothing on the device changes.
 */
export async function readAttributes(
  target: AttributeReadTarget,
  input: AttributeReadInput,
  publish: (payload: DeviceStatePayload) => void,
  signal?: AbortSignal,
): Promise<AttributeReadResult> {
  const { peer, fabricId, nodeId } = target;
  const { endpointId } = input;
  if (!input.attributes.every((address) => isProfileAttribute(address.clusterId, address.attributeId))) {
    throw new ApiError('validation_failed', 'Only the profile attributes of a device can be read.');
  }
  if (!peer.endpoints.has(endpointId)) throw new ApiError('not_found', 'The node has no such endpoint.');
  if (peer.lifecycle.connectionState !== NodeConnectionState.Connected) {
    throw new ApiError('device_unreachable', 'The device is not connected.');
  }
  const endpoint = peer.endpoints.for(endpointId);
  const selectors = input.attributes.flatMap((address) => selectorOf(endpoint, address) ?? []);
  const abort = new AbortController();
  const read = async () => {
    const values: AttributeReadResult['values'] = [];
    // Without the known data versions the device would leave out everything that did not change.
    const request = { ...Read({ fabricFilter: true }, ...selectors), includeKnownVersions: true, abort: abort.signal };
    for await (const chunk of peer.interaction.read(request)) {
      for await (const report of chunk) {
        if (report.kind !== 'attr-value') continue;
        const normalized = toJsonValue(report.value);
        if (!normalized.ok) continue;
        values.push({
          clusterId: report.path.clusterId,
          attributeId: report.path.attributeId,
          value: normalized.value as DeviceStatePayload['value'],
        });
      }
    }
    return values;
  };
  const budget = Math.max(1, (input.deadlineMs ?? DEFAULT_REQUEST_DEADLINE_MS) - DEADLINE_MARGIN_MS);
  let values: AttributeReadResult['values'] = [];
  if (selectors.length > 0) {
    try {
      values = await withTimeout(read(), budget, signal);
    } catch (error) {
      abort.abort();
      throw isStepTimeout(error)
        ? new ApiError('timeout', 'The device did not answer in time.')
        : new ApiError('device_unreachable', 'The device did not answer.');
    }
  }
  const observedAt = new Date().toISOString();
  const device = deviceFactsOf(peer, endpointId);
  for (const entry of values) publish({ fabricId, nodeId, endpointId, ...entry, observedAt, source: 'read', device });
  return { fabricId, nodeId, endpointId, observedAt, values };
}
