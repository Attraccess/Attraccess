import {
  ARGUMENT_KEY_PREFIX,
  HEALTHY_STATES,
  SIMPLE_FLOW_FAILURE_BEHAVIOR,
  UNHEALTHY_STATES,
  healthIdentifierOf,
  nodeKeys,
  readSimpleFlow,
  resultNameOf,
  unhealthyReasonOf,
  type SimpleFlowIdMap,
} from './parse-graph';
import type {
  SimpleFlowConfig,
  SimpleFlowDevice,
  SimpleFlowGraph,
  SimpleFlowGraphEdge,
  SimpleFlowGraphNode,
} from './simple-flow-config';

const COLUMN = 420;
const ROW = 240;

export interface ToGraphOptions {
  /** Makes the id of a node or edge that has none to reuse. Ids are global, so the default is random. */
  newId?: () => string;
}

const randomId = (): string => globalThis.crypto.randomUUID();

/**
 * The canonical graph of a wizard configuration. A node or edge that the graph in `existing` already holds under the
 * same meaning keeps its id (and a node its label), so logs and references stay stable; every node gets a tidy place.
 */
export function toGraph(
  config: SimpleFlowConfig,
  existing?: SimpleFlowGraph,
  options: ToGraphOptions = {},
): SimpleFlowGraph {
  const newId = options.newId ?? randomId;
  const reuse: SimpleFlowIdMap = existing ? readSimpleFlow(existing).ids : { nodes: new Map(), edges: new Map() };
  const nodes: SimpleFlowGraphNode[] = [];
  const edges: SimpleFlowGraphEdge[] = [];
  const usedIds = new Set<string>();
  const unique = (id: string | undefined) => {
    const taken = id === undefined || usedIds.has(id);
    const result = taken ? newId() : id;
    usedIds.add(result);
    return result;
  };
  // Labels name the results of nodes, so they stay unique: a new label never takes one that a kept node holds.
  const labels = new Set([...reuse.nodes.values()].flatMap(({ label }) => (label ? [label] : [])));
  const freeLabel = (fallback: string) => {
    let label = fallback;
    for (let n = 2; labels.has(label); n++) label = `${fallback}_${n}`;
    labels.add(label);
    return label;
  };
  const add: Add = (key, type, x, y, data, fallback) => {
    const before = reuse.nodes.get(key);
    const label = before?.label ?? (fallback ? freeLabel(fallback) : '');
    const node = {
      id: unique(before?.id),
      type,
      position: { x, y },
      data: label ? { ...data, label } : data,
    };
    nodes.push(node);
    return node;
  };
  const connect = (sourceKey: string, source: string, targetKey: string, target: string) => {
    edges.push({
      id: unique(reuse.edges.get(`${sourceKey}>${targetKey}`)),
      source,
      sourceHandle: 'output',
      target,
      targetHandle: 'input',
    });
  };

  const actors = config.devices.filter((device) => device.start || device.end);
  // The canvas flows from top to bottom: a trigger stands centred above the row of its controls, start before end.
  // Each device keeps its own column in both rows, which is also how fromGraph finds the order of the devices again.
  const phases = [
    { phase: 'start', type: 'input.resource.usage.started' },
    { phase: 'end', type: 'input.resource.usage.stopped' },
  ] as const;
  let row = 0;
  for (const { phase, type } of phases) {
    const members = actors.filter((device) => device[phase]);
    if (members.length === 0) continue;
    const triggerKey = nodeKeys.trigger(phase);
    const columns = members.map((device) => actors.indexOf(device));
    const middle = ((Math.min(...columns) + Math.max(...columns)) * COLUMN) / 2;
    const trigger = add(triggerKey, type, middle, ROW * row, {}, '').id;
    row++;
    for (const device of members) {
      const column = actors.indexOf(device);
      const action = device[phase] as NonNullable<SimpleFlowDevice['start']>;
      const key = nodeKeys.control(phase, device);
      const data = {
        provider: device.provider,
        deviceId: device.deviceId,
        parts: [device.part],
        action: action.action,
        ...Object.fromEntries(Object.entries(action.args).map(([name, value]) => [ARGUMENT_KEY_PREFIX + name, value])),
        failureBehavior: SIMPLE_FLOW_FAILURE_BEHAVIOR,
      };
      const { id } = add(key, 'output.device.control', column * COLUMN, ROW * row, data, `${phase}_${column + 1}`);
      connect(triggerKey, trigger, key, id);
    }
    row++;
  }
  if (config.healthMonitoring) addHealth(config.devices, add, connect, ROW * row);
  return { nodes, edges };
}

type Add = (
  key: string,
  type: string,
  x: number,
  y: number,
  data: Record<string, unknown>,
  fallbackLabel: string,
) => SimpleFlowGraphNode;
type Connect = (sourceKey: string, source: string, targetKey: string, target: string) => void;

/** One unhealthy and one healthy rule per device, below the rest; a device in several parts is monitored once. */
function addHealth(devices: SimpleFlowDevice[], add: Add, connect: Connect, top: number): void {
  const refs = [...new Map(devices.map((d) => [`${d.provider}\n${d.deviceId}`, d])).values()];
  refs.forEach((device, index) => {
    const states = { bad: UNHEALTHY_STATES, ok: HEALTHY_STATES };
    (['bad', 'ok'] as const).forEach((role, column) => {
      const trigger = add(
        nodeKeys.health(role, device),
        'input.device.health-changed',
        (2 * index + column) * COLUMN,
        top,
        {
          provider: device.provider,
          deviceId: device.deviceId,
          startWhen: 'becomes',
          states: [...states[role]],
          checkCurrent: true,
        },
        `health_${index + 1}_${role}`,
      );
      const set = add(
        nodeKeys.set(role, device),
        'output.resource.health.set',
        (2 * index + column) * COLUMN,
        top + ROW,
        {
          identifier: healthIdentifierOf(device.provider, device.deviceId),
          status: role === 'bad' ? 'unhealthy' : 'healthy',
          reason: role === 'bad' ? unhealthyReasonOf(resultNameOf(trigger)) : '',
        },
        '',
      );
      connect(nodeKeys.health(role, device), trigger.id, nodeKeys.set(role, device), set.id);
    });
  });
}
