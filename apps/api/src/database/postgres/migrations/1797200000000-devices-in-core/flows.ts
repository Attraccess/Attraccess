// Flows as this migration reads and writes them. Node types are literals on purpose: the product no longer knows them.

export type Data = Record<string, unknown>;

export interface FlowNode {
  id: string;
  type: string;
  data: Data;
}

export interface FlowEdge {
  id: string;
  source: string;
  sourceHandle: string | null;
  target: string;
  targetHandle: string | null;
}

export interface Flow {
  id: number;
  name: string;
  resourceId: number | null;
  nodes: FlowNode[];
  edges: FlowEdge[];
}

/** Identifies a node among all flows. */
export const nodeKey = (flowId: number, nodeId: string): string => `${flowId}:${nodeId}`;

export const isPluginNode = ({ type }: { type: string }): boolean => type.startsWith('plugin.');

export const MQTT_TRIGGER = 'input.mqtt.message.received';
export const MQTT_SEND = 'output.mqtt.sendMessage';
export const MQTT_WAIT = 'processing.mqtt.waitForMessage';
/** What an MQTT trigger becomes when its message only says whether a device is online. */
export const HEALTH_TRIGGER = 'input.device.health-changed';
export const HTTP_SEND = 'output.http.sendRequest';
export const LINK_IN = 'link.in';
export const LINK_OUT = 'link.out';

/** The actions and events of a PC by the old node type. */
export const COMPANION_ACTIONS: Readonly<Record<string, string>> = {
  'output.companion.lock-pc': 'lock',
  'output.companion.unlock-pc': 'unlock',
};
export const COMPANION_EVENTS: Readonly<Record<string, string>> = {
  'input.companion.idle': 'idle',
  'input.companion.active': 'active',
  'input.companion.foreground_app_changed': 'foreground_app_changed',
  'input.companion.usb_device_connected': 'usb_device_connected',
  'input.companion.usb_device_disconnected': 'usb_device_disconnected',
};

const CONVERTED = new Set([
  MQTT_TRIGGER,
  MQTT_SEND,
  MQTT_WAIT,
  HTTP_SEND,
  ...Object.keys(COMPANION_ACTIONS),
  ...Object.keys(COMPANION_EVENTS),
]);
export const isConverted = ({ type }: { type: string }): boolean => CONVERTED.has(type);

/** The nodes a "Send to flow" node continues at. By name it reaches the flows of any resource. */
export function linkReceivers(flows: readonly Flow[], sender: FlowNode): { flow: Flow; node: FlowNode }[] {
  const { mode, name, targets } = sender.data;
  const all = flows.flatMap((flow) =>
    flow.nodes.filter(({ type }) => type === LINK_IN).map((node) => ({ flow, node })),
  );
  if (mode === 'byName') {
    const wanted = typeof name === 'string' ? name.trim() : '';
    return all.filter(
      ({ flow, node }) => flow.resourceId !== null && String(node.data.name ?? '').trim() === wanted && wanted !== '',
    );
  }
  const wanted = new Set(
    (Array.isArray(targets) ? targets : []).map((target) => nodeKey(Number(target?.flowId), String(target?.nodeId))),
  );
  return all.filter(({ flow, node }) => wanted.has(nodeKey(flow.id, node.id)));
}
