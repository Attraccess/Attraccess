import type { AttributeReadResult, DeviceStatePayload } from '@attraccess/matter-contract';
import type { SidecarConnection } from '../client/connection';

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

/** The read values like the `device.state` events the sidecar publishes. */
export function readEvents(read: AttributeReadResult): DeviceStatePayload[] {
  const { fabricId, nodeId, endpointId, observedAt } = read;
  return read.values.map(({ clusterId, attributeId, value }) => ({
    fabricId,
    nodeId,
    endpointId,
    clusterId,
    attributeId,
    value,
    observedAt,
    source: 'read',
  }));
}
