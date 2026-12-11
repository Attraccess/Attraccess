// The Matter devices a resource uses (ATT-1556): the nodes its own flows name in a `plugin.matter.control` node, found
// through the host's flow node lookup (TRIGGER_FLOWS). Nothing is stored (ATT-1505): health and batteries are read live
// from the sidecar like the device pages do, and a device the sidecar cannot speak for is `unknown`, never offline.
import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type {
  MatterResourceBattery,
  MatterResourceDevice,
  MatterResourceDevices,
  MatterResourceFlowUse,
} from '../../shared/resource-devices';
import { MATTER_CONTROL_NODE_TYPE } from '../flow/control-node';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { factsOf, healthView, MatterDeviceReadService, type LiveNode } from './live.service';
import { batteryRow } from './overview.service';
import { MatterEndpointStateService } from './state.service';

/** Nodes read per resource; a resource with more lists the first ones. */
export const MAX_NODES = 500;
/** Devices whose batteries are read at once. */
const PARALLEL_READS = 4;

interface Use {
  endpointIds: Set<number>;
  flows: MatterResourceFlowUse[];
}

/** The flow editor of the node's flow, with the node selected. */
export function flowHref(node: Pick<PluginFlowNodeReference, 'id' | 'resourceId' | 'flowId'>): string {
  const flow = node.flowId === null ? '' : `/${node.flowId}`;
  return `/resources/${node.resourceId}/flows${flow}?node=${encodeURIComponent(node.id)}`;
}

/** The resource's control nodes grouped by the Matter node ID they name, in node order. */
export function usesByNode(nodes: readonly PluginFlowNodeReference[]): Map<string, Use> {
  const uses = new Map<string, Use>();
  for (const node of nodes) {
    const nodeId = node.data.nodeId;
    if (typeof nodeId !== 'string' || nodeId === '') continue;
    const use = uses.get(nodeId) ?? { endpointIds: new Set<number>(), flows: [] };
    const endpointIds = Array.isArray(node.data.endpointIds) ? node.data.endpointIds : [];
    for (const id of endpointIds) if (Number.isInteger(id)) use.endpointIds.add(id as number);
    use.flows.push({ flowNodeId: node.id, flowId: node.flowId, flowName: node.flowName, href: flowHref(node) });
    uses.set(nodeId, use);
  }
  return uses;
}

const sorted = (ids: Set<number>) => [...ids].sort((a, b) => a - b);

/** A device the sidecar cannot speak for now: named by its node ID, state `unknown`. */
function unknownDevice(nodeId: string, use: Use): MatterResourceDevice {
  return {
    nodeId,
    name: `Matter ${nodeId}`,
    productName: null,
    vendorName: null,
    health: { state: 'unknown', since: null, lastContactAt: null, fault: null },
    batteries: [],
    endpointIds: sorted(use.endpointIds),
    flows: use.flows,
  };
}

function liveDevice(live: LiveNode, use: Use, batteries: MatterResourceBattery[]): MatterResourceDevice {
  const facts = factsOf(live.node);
  const health = healthView(live.health);
  return {
    nodeId: live.node.nodeId,
    name: facts.nodeLabel || facts.productName || `Matter ${live.node.nodeId}`,
    productName: facts.productName,
    vendorName: facts.vendorName,
    health: { state: health.state, since: health.since, lastContactAt: health.lastContactAt, fault: health.fault },
    batteries,
    endpointIds: sorted(use.endpointIds),
    flows: use.flows,
  };
}

@Injectable()
export class MatterResourceDevicesService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly states: MatterEndpointStateService,
  ) {}

  async list(resourceId: number): Promise<MatterResourceDevices> {
    const nodes = await this.context.hostData.flows.findNodes({
      type: MATTER_CONTROL_NODE_TYPE,
      resourceId,
      orderById: true,
      limit: MAX_NODES,
    });
    // The lookup filters by resource; a node of any other owner (a global flow has none) never counts.
    const uses = usesByNode(nodes.filter((node) => node.resourceId === resourceId));
    const empty = { resourceId, sidecarAvailable: true, devices: [], missing: [] };
    if (uses.size === 0) return empty;
    let fabric: Map<string, LiveNode>;
    try {
      fabric = new Map((await this.reads.liveNodes()).map((live) => [live.node.nodeId, live]));
    } catch {
      const devices = [...uses.entries()].map(([nodeId, use]) => unknownDevice(nodeId, use));
      return { ...empty, sidecarAvailable: false, devices };
    }
    const present = [...uses.keys()].flatMap((nodeId) => fabric.get(nodeId) ?? []);
    const batteries = await this.batteriesOf(present);
    return {
      ...empty,
      devices: present.map((live, index) => liveDevice(live, uses.get(live.node.nodeId) as Use, batteries[index])),
      missing: [...uses.entries()]
        .filter(([nodeId]) => !fabric.has(nodeId))
        .map(([nodeId, use]) => ({ nodeId, flows: use.flows })),
    };
  }

  /** The batteries of each node, a few nodes at a time; a node that cannot be read has none listed. */
  private async batteriesOf(nodes: LiveNode[]): Promise<MatterResourceBattery[][]> {
    const result: MatterResourceBattery[][] = [];
    for (let start = 0; start < nodes.length; start += PARALLEL_READS) {
      const read = await Promise.allSettled(nodes.slice(start, start + PARALLEL_READS).map((live) => this.read(live)));
      result.push(...read.map((entry) => (entry.status === 'fulfilled' ? entry.value : [])));
    }
    return result;
  }

  private async read(live: LiveNode): Promise<MatterResourceBattery[]> {
    const endpointIds = live.node.endpoints
      .filter((endpoint) => matchProfiles(matchInputOf(endpoint)).some((match) => match.definition.key === 'battery'))
      .map((endpoint) => endpoint.endpointId);
    if (endpointIds.length === 0) return [];
    const snapshot = await this.states.snapshot(live);
    const views = await Promise.allSettled(
      endpointIds.map((endpointId) => this.states.readLive(live, endpointId, snapshot)),
    );
    return views.flatMap((view) => {
      if (view.status !== 'fulfilled') return [];
      const battery = view.value.capabilities.find((capability) => capability.key === 'battery');
      if (!battery) return [];
      const row = batteryRow(live, view.value.endpointId, battery, null);
      return [
        {
          endpointId: row.endpointId,
          name: row.name,
          percent: row.percent,
          chargeLevel: row.chargeLevel,
          attention: row.attention,
        },
      ];
    });
  }
}
