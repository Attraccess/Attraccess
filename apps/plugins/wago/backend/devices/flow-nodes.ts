import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';

/** How saved flow nodes name this plugin's devices: the plugin's name. */
export const WAGO_PROVIDER = 'wago';

const CONTROL_NODE = 'output.device.control';
/** The only device node that is about the controller as a whole. */
const HEALTH_NODE = 'input.device.health-changed';
/** Attraccess' device nodes. Asked for by type, which the host finds by an index, instead of reading every node. */
const DEVICE_NODES = [
  CONTROL_NODE,
  'input.device.state-changed',
  'input.device.event',
  HEALTH_NODE,
  'processing.device.read-state',
  'processing.device.wait',
];

/** One of Attraccess' device nodes that uses a controller. */
export interface WagoFlowNode extends PluginFlowNodeReference {
  controllerId: number;
  /** The Logical Channels the node uses; empty for a node about the controller itself. */
  channelIds: string[];
  /** The node commands its channels. */
  control: boolean;
  action: unknown;
}

const text = (value: unknown): value is string => typeof value === 'string' && value !== '';

function channelsOf({ type, data }: PluginFlowNodeReference): string[] {
  if (type === HEALTH_NODE) return [];
  const parts = type === CONTROL_NODE && Array.isArray(data.parts) ? data.parts.filter(text) : [];
  if (parts.length) return [...new Set(parts)];
  // Nothing selected yet: a node without a channel, rather than no node.
  return [text(data.part) ? data.part : ''];
}

export const toWagoFlowNode = (node: PluginFlowNodeReference): WagoFlowNode => ({
  ...node,
  controllerId: Number(node.data.deviceId),
  channelIds: channelsOf(node),
  control: node.type === CONTROL_NODE,
  action: node.data.action,
});

/** The device nodes of every flow that use a controller, or only those that use the given one. */
export async function findWagoFlowNodes(
  context: PluginContext,
  { controllerId, limit }: { controllerId?: number; limit?: number } = {},
): Promise<WagoFlowNode[]> {
  const dataEquals = {
    provider: WAGO_PROVIDER,
    ...(controllerId === undefined ? {} : { deviceId: String(controllerId) }),
  };
  const found = await Promise.all(
    DEVICE_NODES.map((type) =>
      context.hostData.flows.findNodes({ type, dataEquals, ...(limit === undefined ? {} : { limit }) }),
    ),
  );
  return found.flat().slice(0, limit).map(toWagoFlowNode);
}
