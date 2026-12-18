// A frozen copy of the wizard matcher (libs/application-models/src/lib/simple-flow) as it was when the editor mode of
// existing flows was set. Do not change it with the shared module: the migration must keep doing the same thing.
/**
 * The wizard view of a flow ("simple mode"): which devices a resource switches at the start and the end of a usage
 * session, and whether it is marked unhealthy while a device cannot be reached. It maps to and from the ordinary nodes
 * and edges of a flow, see `toGraph` and `fromGraph`.
 */

/** One device action with its arguments (the settings `arg_<key>` of the control node, without the prefix). */
export interface SimpleFlowAction {
  action: string;
  args: Record<string, unknown>;
}

/** A device and one of its parts, with what happens to it when a usage session starts and ends. */
export interface SimpleFlowDevice {
  provider: string;
  deviceId: string;
  part: string;
  /** Null: nothing happens at the start. */
  start: SimpleFlowAction | null;
  /** Null: nothing happens at the end. */
  end: SimpleFlowAction | null;
}

export interface SimpleFlowConfig {
  devices: SimpleFlowDevice[];
  /** Marks the resource unhealthy while a device is unreachable or faulted, and healthy again when it is reachable. */
  healthMonitoring: boolean;
}

/** A node as the canvas saves it. */
export interface SimpleFlowGraphNode {
  id: string;
  type: string;
  position: { x: number; y: number };
  data?: Record<string, unknown> | null;
}

export interface SimpleFlowGraphEdge {
  id: string;
  source: string;
  sourceHandle?: string | null;
  target: string;
  targetHandle?: string | null;
}

export interface SimpleFlowGraph {
  nodes: SimpleFlowGraphNode[];
  edges: SimpleFlowGraphEdge[];
}

/** Something the wizard cannot show, which switching back to simple mode removes. */
export type SimpleFlowRemoval =
  | { kind: 'node'; nodeId: string; nodeType: string; label?: string }
  | {
      kind: 'setting';
      nodeId: string;
      nodeType: string;
      label?: string;
      /** The name of the setting in the node's data. */
      setting: string;
    }
  | { kind: 'edge'; edgeId: string; source: string; target: string };

export interface SimpleFlowReading {
  config: SimpleFlowConfig;
  /** Empty exactly when the graph fits the wizard. */
  removed: SimpleFlowRemoval[];
}

// Reads a flow graph as a wizard configuration. This file stands alone (it imports only the types of
// simple-flow-config) so that the migration which sets the editor mode of existing flows can keep a frozen copy of it.

const STARTED = 'input.resource.usage.started';
const STOPPED = 'input.resource.usage.stopped';
const CONTROL = 'output.device.control';
const HEALTH_CHANGED = 'input.device.health-changed';
const HEALTH_SET = 'output.resource.health.set';

export const SIMPLE_FLOW_FAILURE_BEHAVIOR = 'fail-flow';
export const UNHEALTHY_STATES = ['faulted', 'unreachable'] as const;
export const HEALTHY_STATES = ['reachable'] as const;
export const ARGUMENT_KEY_PREFIX = 'arg_';

/** The identifier of the health state the wizard sets for a device; admins do not pick it by hand. */
export const healthIdentifierOf = (provider: string, deviceId: string): string => `device:${provider}:${deviceId}`;
/** The result of a device node is found under its label, `device` when it has none. */
export const DEFAULT_RESULT_NAME = 'device';
/**
 * The reason of the unhealthy state: the device's name and health, read from the result of the health trigger. The name
 * is inserted raw (`{{{…}}}`): `{{…}}` would HTML-escape a name such as "Bob's Laser & Engraver".
 */
export const unhealthyReasonOf = (resultName: string): string =>
  `{{{${resultName}.deviceName}}} is {{${resultName}.health}}`;

type Phase = 'start' | 'end';
type Role = 'bad' | 'ok';
type Data = Record<string, unknown>;

const dataOf = (node: SimpleFlowGraphNode): Data =>
  node.data && typeof node.data === 'object' && !Array.isArray(node.data) ? node.data : {};
const text = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);
const sameStates = (value: unknown, expected: readonly string[]): boolean =>
  Array.isArray(value) &&
  new Set(value).size === value.length &&
  value.length === expected.length &&
  expected.every((state) => value.includes(state));

/** Where the nodes and edges of a read graph are, by their meaning: how `toGraph` finds ids to keep. */
export interface SimpleFlowIdMap {
  nodes: Map<string, { id: string; label?: string }>;
  edges: Map<string, string>;
}

export const nodeKeys = {
  trigger: (phase: Phase) => `trigger:${phase}`,
  control: (phase: Phase, d: { provider: string; deviceId: string; part: string }) =>
    `control:${phase}:${d.provider}:${d.deviceId}:${d.part}`,
  health: (role: Role, d: { provider: string; deviceId: string }) => `health:${role}:${d.provider}:${d.deviceId}`,
  set: (role: Role, d: { provider: string; deviceId: string }) => `set:${role}:${d.provider}:${d.deviceId}`,
};

interface Control {
  node: SimpleFlowGraphNode;
  phase: Phase;
  device: Omit<SimpleFlowDevice, 'start' | 'end'>;
  action: SimpleFlowAction;
  edge: SimpleFlowGraphEdge;
}

/** An edge from the main output to the input; older edges were stored without handles, which mean the same. */
const isOutputEdge = (edge: SimpleFlowGraphEdge, source: string, target: string) =>
  edge.source === source &&
  edge.target === target &&
  (edge.sourceHandle ?? 'output') === 'output' &&
  (edge.targetHandle ?? 'input') === 'input';

function readControl(node: SimpleFlowGraphNode): Omit<Control, 'phase' | 'edge' | 'node'> | null {
  const data = dataOf(node);
  const [provider, deviceId, action] = [text(data.provider), text(data.deviceId), text(data.action)];
  const parts = data.parts;
  if (!provider || !deviceId || !action || !Array.isArray(parts) || parts.length !== 1) return null;
  const part = text(parts[0]);
  if (!part) return null;
  const args = Object.fromEntries(
    Object.entries(data)
      .filter(([key]) => key.startsWith(ARGUMENT_KEY_PREFIX))
      .map(([key, value]) => [key.slice(ARGUMENT_KEY_PREFIX.length), value]),
  );
  return { device: { provider, deviceId, part }, action: { action, args } };
}

const CONTROL_SETTINGS = new Set(['provider', 'deviceId', 'label', 'parts', 'action', 'failureBehavior']);

/** The settings of a kept control node that the wizard does not show or fixes to a default. */
function controlSettingProblems(node: SimpleFlowGraphNode): string[] {
  const data = dataOf(node);
  const extra = Object.keys(data).filter((key) => !CONTROL_SETTINGS.has(key) && !key.startsWith(ARGUMENT_KEY_PREFIX));
  const behavior = data.failureBehavior;
  const resets = behavior !== undefined && behavior !== SIMPLE_FLOW_FAILURE_BEHAVIOR;
  return [...extra, ...(resets ? ['failureBehavior'] : [])];
}

function healthRole(node: SimpleFlowGraphNode): { role: Role; device: { provider: string; deviceId: string } } | null {
  const data = dataOf(node);
  const [provider, deviceId] = [text(data.provider), text(data.deviceId)];
  if (!provider || !deviceId || data.startWhen !== 'becomes') return null;
  if (sameStates(data.states, UNHEALTHY_STATES)) return { role: 'bad', device: { provider, deviceId } };
  if (sameStates(data.states, HEALTHY_STATES)) return { role: 'ok', device: { provider, deviceId } };
  return null;
}

const HEALTH_TRIGGER_SETTINGS = new Set(['provider', 'deviceId', 'label', 'startWhen', 'states', 'checkCurrent']);

function healthTriggerProblems(node: SimpleFlowGraphNode): string[] {
  const data = dataOf(node);
  const extra = Object.keys(data).filter((key) => {
    if (HEALTH_TRIGGER_SETTINGS.has(key)) return false;
    if (key === 'ignoreConnectionLoss') return data[key] !== false;
    if (key === 'parts') return !(Array.isArray(data[key]) && data[key].length === 0);
    return true;
  });
  return data.checkCurrent === true ? extra : [...extra, 'checkCurrent'];
}

function healthSetProblems(
  node: SimpleFlowGraphNode,
  trigger: SimpleFlowGraphNode,
  role: Role,
  device: { provider: string; deviceId: string },
) {
  const data = dataOf(node);
  const problems = Object.keys(data).filter((key) => !['identifier', 'status', 'reason', 'label'].includes(key));
  if (data.identifier !== healthIdentifierOf(device.provider, device.deviceId)) problems.push('identifier');
  const reason = role === 'bad' ? unhealthyReasonOf(resultNameOf(trigger)) : '';
  if ((data.reason ?? '') !== reason) problems.push('reason');
  return problems;
}

const labelOf = (node: SimpleFlowGraphNode) => text(dataOf(node).label) ?? undefined;
export const resultNameOf = (node: SimpleFlowGraphNode): string => labelOf(node) ?? DEFAULT_RESULT_NAME;
const xOf = (node: SimpleFlowGraphNode): number => {
  const x = Number(node.position?.x);
  return Number.isFinite(x) ? x : 0;
};
const describe = (node: SimpleFlowGraphNode) => ({ nodeId: node.id, nodeType: node.type, label: labelOf(node) });

/** What the wizard shows of a graph, what it cannot show, and which node and edge ids stand for what. */
export function readSimpleFlow(graph: SimpleFlowGraph): SimpleFlowReading & { ids: SimpleFlowIdMap } {
  const nodes = graph.nodes;
  const edges = graph.edges;
  const ids: SimpleFlowIdMap = { nodes: new Map(), edges: new Map() };
  const keptNodes = new Map<string, string>(); // node id -> key
  const keptEdges = new Map<string, string>(); // edge id -> key
  const settings: SimpleFlowRemoval[] = [];
  const keep = (node: SimpleFlowGraphNode, key: string, problems: string[] = []) => {
    keptNodes.set(node.id, key);
    ids.nodes.set(key, { id: node.id, label: labelOf(node) });
    for (const setting of problems) settings.push({ kind: 'setting', ...describe(node), setting });
  };
  const keepEdge = (edge: SimpleFlowGraphEdge, key: string) => {
    keptEdges.set(edge.id, key);
    ids.edges.set(key, edge.id);
  };

  const byId = new Map(nodes.map((node) => [node.id, node]));
  const triggerOf = (phase: Phase) => {
    const type = phase === 'start' ? STARTED : STOPPED;
    return nodes.filter((node) => node.type === type);
  };

  // Controls hang below a usage trigger: the first trigger of a type that holds one is the one the wizard shows.
  const controls: Control[] = [];
  const primary = new Map<Phase, SimpleFlowGraphNode>();
  for (const phase of ['start', 'end'] as const) {
    const triggers = triggerOf(phase);
    const candidates = nodes.filter((node) => node.type === CONTROL && readControl(node));
    const hung = triggers.find((trigger) =>
      edges.some(
        (edge) =>
          edge.source === trigger.id && candidates.some((control) => isOutputEdge(edge, trigger.id, control.id)),
      ),
    );
    if (!hung) continue;
    primary.set(phase, hung);
    const seen = new Set<string>();
    for (const node of candidates) {
      const edge = edges.find((candidate) => isOutputEdge(candidate, hung.id, node.id));
      if (!edge) continue;
      const read = readControl(node) as NonNullable<ReturnType<typeof readControl>>;
      const key = nodeKeys.control(phase, read.device);
      if (seen.has(key)) continue;
      seen.add(key);
      controls.push({ node, phase, edge, ...read });
    }
  }
  // A control node under both triggers is the one of the first phase that claimed it.
  const claimed = new Set<string>();
  const phaseControls = controls.filter(({ node }) => !claimed.has(node.id) && claimed.add(node.id));
  for (const [phase, trigger] of primary) {
    if (phaseControls.some((control) => control.phase === phase)) {
      keep(
        trigger,
        nodeKeys.trigger(phase),
        Object.keys(dataOf(trigger)).filter((key) => key !== 'label'),
      );
    }
  }
  for (const control of phaseControls) {
    keep(control.node, nodeKeys.control(control.phase, control.device), controlSettingProblems(control.node));
    keepEdge(control.edge, `${nodeKeys.trigger(control.phase)}>${nodeKeys.control(control.phase, control.device)}`);
  }

  // The devices the wizard lists, each once, from left to right (toGraph gives each device its own column).
  const devices: SimpleFlowDevice[] = [];
  const leftToRight = nodes
    .map((node, index) => ({ node, index }))
    .sort((a, b) => xOf(a.node) - xOf(b.node) || a.index - b.index);
  for (const { node } of leftToRight) {
    const control = phaseControls.find((candidate) => candidate.node === node);
    if (!control) continue;
    let device = devices.find(
      (d) =>
        d.provider === control.device.provider &&
        d.deviceId === control.device.deviceId &&
        d.part === control.device.part,
    );
    if (!device) devices.push((device = { ...control.device, start: null, end: null }));
    device[control.phase] = control.action;
  }

  const healthOn = readHealth(nodes, edges, devices, keep, keepEdge);

  const removed: SimpleFlowRemoval[] = [];
  for (const node of nodes) {
    if (!keptNodes.has(node.id)) removed.push({ kind: 'node', ...describe(node) });
  }
  removed.push(...settings);
  const seenEdges = new Set<string>();
  for (const edge of edges) {
    if (!byId.has(edge.source) || !byId.has(edge.target)) continue;
    const key = `${edge.source}|${edge.sourceHandle}|${edge.target}|${edge.targetHandle}`;
    const duplicate = seenEdges.has(key);
    seenEdges.add(key);
    const bothKept = keptNodes.has(edge.source) && keptNodes.has(edge.target);
    if (bothKept && (!keptEdges.has(edge.id) || duplicate)) {
      removed.push({ kind: 'edge', edgeId: edge.id, source: edge.source, target: edge.target });
    }
  }
  const config: SimpleFlowConfig = { devices, healthMonitoring: healthOn };
  return { config, removed, ids };
}

/**
 * Health monitoring is on when every device has its pair (unhealthy / healthy) of device health trigger and health
 * state node; a graph with some of it is read as off, and those nodes are not shown.
 */
function readHealth(
  nodes: SimpleFlowGraphNode[],
  edges: SimpleFlowGraphEdge[],
  devices: SimpleFlowDevice[],
  keep: (node: SimpleFlowGraphNode, key: string, problems?: string[]) => void,
  keepEdge: (edge: SimpleFlowGraphEdge, key: string) => void,
): boolean {
  const refs = [...new Map(devices.map((d) => [`${d.provider}\n${d.deviceId}`, d])).values()];
  if (refs.length === 0) return false;
  type Pair = { trigger: SimpleFlowGraphNode; set: SimpleFlowGraphNode; edge: SimpleFlowGraphEdge };
  const found = new Map<string, Pair>();
  const usedSets = new Set<string>();
  for (const node of nodes) {
    if (node.type !== HEALTH_CHANGED) continue;
    const read = healthRole(node);
    if (!read || !refs.some((d) => d.provider === read.device.provider && d.deviceId === read.device.deviceId))
      continue;
    const key = nodeKeys.health(read.role, read.device);
    if (found.has(key)) continue;
    let edge: SimpleFlowGraphEdge | undefined;
    const set = nodes.find((candidate) => {
      if (candidate.type !== HEALTH_SET || usedSets.has(candidate.id)) return false;
      if (dataOf(candidate).status !== (read.role === 'bad' ? 'unhealthy' : 'healthy')) return false;
      edge = edges.find((possible) => isOutputEdge(possible, node.id, candidate.id));
      return edge !== undefined;
    });
    if (!set || !edge) continue;
    usedSets.add(set.id);
    found.set(key, { trigger: node, set, edge });
  }
  const complete = refs.every((d) => (['bad', 'ok'] as const).every((role) => found.has(nodeKeys.health(role, d))));
  if (!complete) return false;
  for (const d of refs) {
    for (const role of ['bad', 'ok'] as const) {
      const pair = found.get(nodeKeys.health(role, d)) as Pair;
      keep(pair.trigger, nodeKeys.health(role, d), healthTriggerProblems(pair.trigger));
      keep(pair.set, nodeKeys.set(role, d), healthSetProblems(pair.set, pair.trigger, role, d));
      keepEdge(pair.edge, `${nodeKeys.health(role, d)}>${nodeKeys.set(role, d)}`);
    }
  }
  return true;
}

/** The wizard view of a graph and everything it cannot show. The graph fits the wizard exactly when `removed` is empty. */
export function fromGraph(graph: SimpleFlowGraph): SimpleFlowReading {
  const { config, removed } = readSimpleFlow(graph);
  return { config, removed };
}

export const fitsSimpleFlow = (graph: SimpleFlowGraph): boolean => readSimpleFlow(graph).removed.length === 0;
