import type { AttributeReadResult } from '@attraccess/matter-contract';
import type { SidecarConnection } from '../client/connection';
import type { StateEvent } from '../devices/state.service';

type Address = { clusterId: number; attributeId: number };

/** One fresh read from the device through the sidecar. Non-physical. */
export function readFromDevice(
  connection: SidecarConnection,
  target: { nodeId: string; endpointId: number; attributes: Address[] },
  deadlineMs: number,
  correlationId?: string,
): Promise<AttributeReadResult> {
  const { nodeId, endpointId, attributes } = target;
  return connection.request('attributes.read', {
    params: { nodeId },
    body: { endpointId, attributes, deadlineMs },
    timeoutMs: deadlineMs,
    correlationId,
  });
}

/** The read values as the state service ingests them, like the `device.state` events the sidecar publishes. */
export function readEvents(read: AttributeReadResult): StateEvent[] {
  const { fabricId, nodeId, endpointId, observedAt } = read;
  return read.values.map(({ clusterId, attributeId, value }) => ({
    type: 'device.state',
    payload: { fabricId, nodeId, endpointId, clusterId, attributeId, value, observedAt, source: 'read' },
  }));
}
