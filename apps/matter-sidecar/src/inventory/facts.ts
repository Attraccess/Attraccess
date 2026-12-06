import type { DeviceFacts } from '@attraccess/matter-contract';
import type { ClientNode } from '@matter/main';

type State = Record<string, Record<string, unknown> | undefined>;

const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value.slice(0, 32) : null);

const factsFrom = (state: Record<string, unknown> | undefined): DeviceFacts => ({
  uniqueId: text(state?.uniqueId),
  nodeLabel: text(state?.nodeLabel),
  vendorName: text(state?.vendorName),
  productName: text(state?.productName),
  serialNumber: text(state?.serialNumber),
});

/**
 * Who `endpointId` of the node is, as the device described itself: the bridged device on a bridged endpoint, otherwise
 * the node. Undefined when the structure cannot be read (a node being removed).
 */
export function deviceFactsOf(peer: ClientNode, endpointId: number): DeviceFacts | undefined {
  try {
    const endpoint = endpointId !== 0 && peer.endpoints.has(endpointId) ? peer.endpoints.for(endpointId) : undefined;
    const bridged = (endpoint?.state as State | undefined)?.bridgedDeviceBasicInformation;
    return factsFrom(bridged ?? (peer.state as State).basicInformation);
  } catch {
    return undefined;
  }
}
