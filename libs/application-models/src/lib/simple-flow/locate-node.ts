import { readSimpleFlow, nodeKeys } from './parse-graph';
import type { SimpleFlowGraph } from './simple-flow-config';

/** The card of the wizard that a node of the graph belongs to. `part` is null for a node of the whole device. */
export interface SimpleFlowCardRef {
  provider: string;
  deviceId: string;
  part: string | null;
}

/**
 * The card of the wizard that shows a node: the start or end control of a device and part, or, for the health nodes of
 * a device (trigger and set), the device. Null when the wizard shows the node on no card.
 */
export function simpleFlowCardOfNode(graph: SimpleFlowGraph, nodeId: string): SimpleFlowCardRef | null {
  const { config, ids } = readSimpleFlow(graph);
  const is = (key: string) => ids.nodes.get(key)?.id === nodeId;
  for (const device of config.devices) {
    const { provider, deviceId, part } = device;
    if (
      (device.start && is(nodeKeys.control('start', device))) ||
      (device.end && is(nodeKeys.control('end', device)))
    ) {
      return { provider, deviceId, part };
    }
  }
  for (const { provider, deviceId } of config.devices) {
    const health = (['bad', 'ok'] as const).some(
      (role) => is(nodeKeys.health(role, { provider, deviceId })) || is(nodeKeys.set(role, { provider, deviceId })),
    );
    if (health) return { provider, deviceId, part: null };
  }
  return null;
}
