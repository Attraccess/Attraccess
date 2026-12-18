// Converts all flows together, because links carry data from one to another.
import type { CustomDeviceDefinition, FlowRepairProblem } from './types';
import { groupBy } from 'lodash-es';
import { randomUUID } from 'node:crypto';
import { convertNode, isProblem } from './convert-node';
import { followData, type DataFlow } from './data-flow';
import { DeviceBuilder, type Encrypt } from './device-builder';
import {
  HEALTH_TRIGGER,
  isConverted,
  isPluginNode,
  LINK_OUT,
  linkReceivers,
  nodeKey,
  type Flow,
  type FlowNode,
} from './flows';
import { chooseLabels } from './labels';
import { cut, shortText, uniqueName } from './names';
import { findOnlineReports, HEALTH_LABEL, ownReport, type OnlineReport } from './online-reports';
import { flowProblem, type Problem } from './problems';
import { readReferences, rewriteNode, rewriteTemplate, type Labels, type References } from './references';

export interface World {
  flows: readonly Flow[];
  resourceNames: ReadonlyMap<number, string>;
  servers: ReadonlySet<number>;
  /** For the names of devices of one owner that use several servers. */
  serverNames?: ReadonlyMap<number, string>;
  pcs: ReadonlySet<number>;
}

export interface FlowResult {
  /** As it was before. */
  old: Flow;
  /** Without plugin nodes and with device nodes. */
  nodes: FlowNode[];
  /** Why it has to stop; empty when it was converted. */
  problems: FlowRepairProblem[];
  /** Removed plugin nodes. */
  removed: FlowNode[];
  /** Nodes that read a name by themselves which an answer could have had before. */
  noLongerRead: { node: FlowNode; name: string }[];
  /** Whether any node is a device node now. */
  converted: boolean;
}

export interface Conversion {
  flows: FlowResult[];
  devices(encrypt: Encrypt): { id: string; name: string; definition: CustomDeviceDefinition }[];
}

function withoutPlugins(flow: Flow): Flow {
  const nodes = flow.nodes.filter((node) => !isPluginNode(node));
  const ids = new Set(nodes.map(({ id }) => id));
  return { ...flow, nodes, edges: flow.edges.filter(({ source, target }) => ids.has(source) && ids.has(target)) };
}

/** Flows that links connect, so they share their data and the labels in it. */
function linkedFlows(flows: readonly Flow[]): Map<number, ReadonlySet<number>> {
  const groups = new Map<number, Set<number>>(flows.map(({ id }) => [id, new Set([id])]));
  for (const flow of flows) {
    for (const sender of flow.nodes.filter(({ type }) => type === LINK_OUT)) {
      for (const { flow: receiver } of linkReceivers(flows, sender)) {
        const [group, other] = [groups.get(flow.id), groups.get(receiver.id)];
        if (!group || !other || group === other) continue;
        for (const id of other) {
          group.add(id);
          groups.set(id, group);
        }
      }
    }
  }
  return groups;
}

type ReferencesByNode = ReadonlyMap<string, References>;

function readAll(flows: readonly Flow[], data: DataFlow): ReferencesByNode {
  return new Map(
    flows.flatMap((flow) =>
      flow.nodes.map((node) => {
        const key = nodeKey(flow.id, node.id);
        return [key, readReferences(node, data.shapes.get(key) ?? [])] as const;
      }),
    ),
  );
}

function labelsOf(flows: readonly Flow[], references: ReferencesByNode): Labels {
  const groups = linkedFlows(flows);
  const taken = new Map<ReadonlySet<number>, Set<string>>();
  const apart = new Map<string, Set<string>>();
  const separate = (a: string, b: string) => apart.set(a, (apart.get(a) ?? new Set()).add(b));
  const owners = new Map<string, ReadonlySet<string>>();
  for (const flow of flows) {
    const group = groups.get(flow.id) ?? new Set([flow.id]);
    const names = taken.get(group) ?? new Set<string>();
    taken.set(group, names);
    for (const node of flow.nodes) {
      const key = nodeKey(flow.id, node.id);
      owners.set(key, names);
      const found = references.get(key);
      for (const name of found?.taken ?? []) names.add(name);
      for (const [producer, others] of found?.apart ?? []) {
        for (const other of others) {
          separate(producer, other);
          separate(other, producer);
        }
      }
    }
  }
  const producers = flows.flatMap((flow) => flow.nodes.filter(isConverted).map(({ id }) => nodeKey(flow.id, id)));
  return chooseLabels(producers, apart, (producer) => owners.get(producer) ?? new Set());
}

/** One device has one kind: HTTP, or MQTT with one server. An owner that uses several gets several devices. */
type Device = {
  id: string;
  owner: string;
  name: string;
  kind: 'http' | 'mqtt';
  serverId: number | null;
  builder: DeviceBuilder;
};

const MAX_NAME = 200;
const withSuffix = (name: string, suffix: string): string => `${cut(name, MAX_NAME - suffix.length)}${suffix}`;

const ownerOf = ({ id, resourceId }: Flow): string => (resourceId === null ? `flow ${id}` : `resource ${resourceId}`);
const topicKey = ({ serverId, topic }: OnlineReport): string => `${serverId} ${topic}`;

/** Starts for what a message started it for: the device says it is online or offline, or the broker had kept that. */
const healthTrigger = (node: FlowNode, deviceId: string): FlowNode => ({
  ...node,
  type: HEALTH_TRIGGER,
  data: {
    // Still `custom`: 1797400000000 gives every node the kind of its device.
    provider: 'custom',
    deviceId,
    startWhen: 'becomes',
    states: ['reachable', 'unreachable'],
    checkCurrent: true,
    ignoreConnectionLoss: true,
    label: HEALTH_LABEL,
  },
});

class Converter {
  private readonly devices = new Map<string, Device>();
  /** The devices that do more than report, by their owner and the topic they report on. */
  private readonly reporting = new Map<string, Device>();
  private readonly flows: Flow[];
  private readonly data: DataFlow;
  private readonly references: ReferencesByNode;
  private readonly labels: Labels;

  constructor(private readonly world: World) {
    this.flows = this.withOnlineReports(world.flows.map(withoutPlugins));
    this.data = followData(this.flows);
    this.references = readAll(this.flows, this.data);
    this.labels = labelsOf(this.flows, this.references);
  }

  convert(): Conversion {
    const flows = this.world.flows.map((old, index) => this.flow(old, this.flows[index]));
    const devices = [...this.devices.values()].filter(({ builder }) => !builder.isEmpty);
    return {
      flows,
      devices: (encrypt) => {
        const names = new Set<string>();
        return devices.map((device) => {
          const own = uniqueName(this.nameOf(device, devices), names);
          names.add(own);
          return { id: device.id, name: own, definition: device.builder.definition(encrypt) };
        });
      },
    };
  }

  /** The name of the owner; only when it has several devices, with what tells them apart. */
  private nameOf(device: Device, all: readonly Device[]): string {
    const own = all.filter(({ owner }) => owner === device.owner);
    if (own.length === 1) return device.name;
    if (device.kind === 'http') return withSuffix(device.name, ' (HTTP)');
    if (own.filter(({ kind }) => kind === 'mqtt').length === 1) return withSuffix(device.name, ' (MQTT)');
    const server = device.serverId === null ? '' : (this.world.serverNames?.get(device.serverId) ?? device.serverId);
    return withSuffix(device.name, ` (MQTT, ${shortText(String(server), 60)})`);
  }

  /**
   * Gives the devices the topics on which they say whether they are online, and starts the flows that only set a health
   * from them at the health of the device.
   */
  private withOnlineReports(flows: Flow[]): Flow[] {
    const found = findOnlineReports(flows, this.world.servers);
    const reportOf = (flow: Flow, node: FlowNode) => found.get(nodeKey(flow.id, node.id));
    for (const own of Object.values(groupBy(flows, ownerOf))) {
      const nodes = own.flatMap((flow) => flow.nodes);
      const reports = own.flatMap((flow) => flow.nodes.flatMap((node) => reportOf(flow, node)?.report ?? []));
      const report = ownReport(nodes, reports);
      if (!report) continue;
      const device = this.deviceOf(own[0], 'mqtt', report.serverId);
      device.builder.reportsOnline(report);
      this.reporting.set(`${ownerOf(own[0])} ${topicKey(report)}`, device);
    }
    return flows.map((flow) => {
      const changed = new Map<string, FlowNode>();
      for (const node of flow.nodes) {
        const { report, comparisons } = reportOf(flow, node) ?? {};
        if (!report || !comparisons) continue;
        changed.set(node.id, healthTrigger(node, this.reportingDevice(flow, report).id));
        for (const other of flow.nodes) {
          const data = comparisons.get(other.id);
          if (data) changed.set(other.id, { ...other, data });
        }
      }
      return changed.size === 0 ? flow : { ...flow, nodes: flow.nodes.map((node) => changed.get(node.id) ?? node) };
    });
  }

  /** The device of the flow when the report is its own; otherwise one that does nothing but report. */
  private reportingDevice(flow: Flow, report: OnlineReport): Device {
    const own = this.reporting.get(`${ownerOf(flow)} ${topicKey(report)}`);
    if (own) return own;
    const name = shortText(report.topic.split('/').slice(0, -1).join('/'), 150);
    const device = this.device(`report ${topicKey(report)}`, name, 'mqtt', report.serverId);
    device.builder.reportsOnline(report);
    return device;
  }

  /** One HTTP device and one MQTT device per server and resource, for all its flows; the same per global flow. */
  private deviceOf(flow: Flow, kind: Device['kind'], serverId: unknown = null): Device {
    const { name, resourceId } = flow;
    const wanted = resourceId === null ? name : this.world.resourceNames.get(resourceId);
    return this.device(ownerOf(flow), wanted?.trim() || 'Device', kind, serverId);
  }

  /** `serverId` that is no server of the world still gets a device, which stays empty and is not kept. */
  private device(owner: string, name: string, kind: Device['kind'], serverId: unknown = null): Device {
    const key = kind === 'http' ? `${owner} http` : `${owner} mqtt ${String(serverId)}`;
    const known = this.devices.get(key);
    if (known) return known;
    const server = typeof serverId === 'number' ? serverId : null;
    const device = { id: randomUUID(), owner, name, kind, serverId: server, builder: new DeviceBuilder() };
    this.devices.set(key, device);
    return device;
  }

  private flow(old: Flow, flow: Flow): FlowResult {
    const results = flow.nodes.map((node) => ({ node, ...this.node(flow, node) }));
    return {
      old,
      nodes: results.map(({ result }) => result),
      problems: results.flatMap(({ node, problems }) => problems.map((problem) => flowProblem(node, problem))),
      removed: old.nodes.filter(isPluginNode),
      noLongerRead: results.flatMap(({ node, lostNames }) => lostNames.map((name) => ({ node, name }))),
      converted: flow.nodes.some((node) => isConverted(node) || node.type === HEALTH_TRIGGER),
    };
  }

  private node(flow: Flow, node: FlowNode): { result: FlowNode; problems: Problem[]; lostNames: string[] } {
    const key = nodeKey(flow.id, node.id);
    const shapes = this.data.shapes.get(key) ?? [];
    const { problems, lostNames } = this.references.get(key) ?? { problems: [], lostNames: [] };
    const all = this.data.tooMany.has(key) ? [...problems, TOO_MANY_WAYS] : [...problems];
    if (!isConverted(node)) {
      const result = all.length === 0 ? { ...node, data: rewriteNode(node, shapes, this.labels) } : node;
      return { result, problems: all, lostNames };
    }
    const result = convertNode(node, {
      servers: this.world.servers,
      pcs: this.world.pcs,
      devices: {
        http: () => this.deviceOf(flow, 'http'),
        mqtt: (serverId) => this.deviceOf(flow, 'mqtt', serverId),
      },
      label: this.labels.get(key) ?? 'device',
      rewrite: (expression) => (all.length === 0 ? rewriteTemplate(expression, shapes, this.labels) : expression),
    });
    if (!isProblem(result)) return { result, problems: all, lostNames };
    const known = result.code === 'broken_template' && all.some(({ code }) => code === 'broken_template');
    return { result: node, problems: known ? all : [...all, result], lostNames };
  }
}

const TOO_MANY_WAYS: Problem = {
  field: null,
  expression: null,
  code: 'ambiguous_name',
  details: { name: '*', first: null, second: null },
};

export const convertFlows = (world: World): Conversion => new Converter(world).convert();
