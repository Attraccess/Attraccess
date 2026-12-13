// Converts all flows together, because links carry data from one to another.
import type { CustomDeviceDefinition, FlowRepairProblem } from '@attraccess/application-models';
import { randomUUID } from 'node:crypto';
import { convertNode, isProblem } from './convert-node';
import { followData, type DataFlow } from './data-flow';
import { DeviceBuilder, type Encrypt } from './device-builder';
import { isConverted, isPluginNode, LINK_OUT, linkReceivers, nodeKey, type Flow, type FlowNode } from './flows';
import { chooseLabels } from './labels';
import { uniqueName } from './names';
import { flowProblem, type Problem } from './problems';
import { readReferences, rewriteNode, rewriteTemplate, type Labels, type References } from './references';

export interface World {
  flows: readonly Flow[];
  resourceNames: ReadonlyMap<number, string>;
  servers: ReadonlySet<number>;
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

type Device = { id: string; name: string; builder: DeviceBuilder };

class Converter {
  private readonly devices = new Map<string, Device>();
  private readonly flows: Flow[];
  private readonly data: DataFlow;
  private readonly references: ReferencesByNode;
  private readonly labels: Labels;

  constructor(private readonly world: World) {
    this.flows = world.flows.map(withoutPlugins);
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
        return devices.map(({ id, name, builder }) => {
          const own = uniqueName(name, names);
          names.add(own);
          return { id, name: own, definition: builder.definition(encrypt) };
        });
      },
    };
  }

  /** One per resource, for all its flows; one per global flow. */
  private deviceOf({ id, name, resourceId }: Flow): Device {
    const key = resourceId === null ? `flow ${id}` : `resource ${resourceId}`;
    const known = this.devices.get(key);
    if (known) return known;
    const wanted = (resourceId === null ? name : this.world.resourceNames.get(resourceId))?.trim() || 'Device';
    const device = { id: randomUUID(), name: wanted, builder: new DeviceBuilder() };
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
      converted: flow.nodes.some(isConverted),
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
      device: this.deviceOf(flow),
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
