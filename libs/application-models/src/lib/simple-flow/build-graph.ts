import {
  ARGUMENT_KEY_PREFIX,
  HEALTHY_STATES,
  SIMPLE_FLOW_FAILURE_BEHAVIOR,
  UNHEALTHY_STATES,
  healthIdentifierOf,
  nodeKeys,
  readSimpleFlow,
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
const ROW = 220;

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
  const add = (key: string, type: string, x: number, y: number, data: Record<string, unknown>, fallback: string) => {
    const before = reuse.nodes.get(key);
    const label = before?.label ?? fallback;
    const node = {
      id: unique(before?.id),
      type,
      position: { x, y },
      data: label ? { ...data, label } : data,
    };
    nodes.push(node);
    return node.id;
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
  const triggers = { start: undefined as string | undefined, end: undefined as string | undefined };
  const phases = [
    { phase: 'start', type: 'input.resource.usage.started', x: 0 },
    { phase: 'end', type: 'input.resource.usage.stopped', x: COLUMN },
  ] as const;
  for (const { phase, type, x } of phases) {
    if (actors.some((device) => device[phase])) {
      triggers[phase] = add(nodeKeys.trigger(phase), type, x, 0, {}, '');
    }
  }
  for (const { phase, x } of phases) {
    let row = 0;
    actors.forEach((device, index) => {
      const action = device[phase];
      if (!action) return;
      const key = nodeKeys.control(phase, device);
      const data = {
        provider: device.provider,
        deviceId: device.deviceId,
        parts: [device.part],
        action: action.action,
        ...Object.fromEntries(Object.entries(action.args).map(([name, value]) => [ARGUMENT_KEY_PREFIX + name, value])),
        failureBehavior: SIMPLE_FLOW_FAILURE_BEHAVIOR,
      };
      const id = add(key, 'output.device.control', x, ROW * (1 + row++), data, `${phase}_${index + 1}`);
      connect(nodeKeys.trigger(phase), triggers[phase] as string, key, id);
    });
  }
  if (config.healthMonitoring) addHealth(config.devices, add, connect, ROW * (2 + actors.length));
  return { nodes, edges };
}

type Add = (key: string, type: string, x: number, y: number, data: Record<string, unknown>, label: string) => string;
type Connect = (sourceKey: string, source: string, targetKey: string, target: string) => void;

/** One unhealthy and one healthy rule per device, below the rest; a device in several parts is monitored once. */
function addHealth(devices: SimpleFlowDevice[], add: Add, connect: Connect, top: number): void {
  const refs = [...new Map(devices.map((d) => [`${d.provider}\n${d.deviceId}`, d])).values()];
  refs.forEach((device, index) => {
    const y = top + index * ROW;
    const states = { bad: UNHEALTHY_STATES, ok: HEALTHY_STATES };
    (['bad', 'ok'] as const).forEach((role, column) => {
      const trigger = add(
        nodeKeys.health(role, device),
        'input.device.health-changed',
        column * 2 * COLUMN,
        y,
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
        column * 2 * COLUMN + COLUMN,
        y,
        {
          identifier: healthIdentifierOf(device.provider, device.deviceId),
          status: role === 'bad' ? 'unhealthy' : 'healthy',
          reason: role === 'bad' ? unhealthyReasonOf(device.deviceId) : '',
        },
        '',
      );
      connect(nodeKeys.health(role, device), trigger, nodeKeys.set(role, device), set);
    });
  });
}
