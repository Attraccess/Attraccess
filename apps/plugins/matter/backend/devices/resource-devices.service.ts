// The Matter devices a resource uses (ATT-1556): the nodes its own flows name in a Matter node (`plugin.matter.*`), found
// through the host's flow node lookup (TRIGGER_FLOWS). Nothing is stored (ATT-1505): health and batteries are read live
// from the sidecar like the device pages do, and a device the sidecar cannot speak for is `unknown`, never offline.
import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { BatteryOverviewRow } from '../../shared/devices';
import type {
  MatterResourceBattery,
  MatterResourceDevice,
  MatterResourceDevices,
  MatterResourceFlowUse,
} from '../../shared/resource-devices';
import { MATTER_NODE_TYPE_PREFIX } from '../flow/node-types';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { factsOf, healthView, MatterDeviceReadService, type LiveNode } from './live.service';
import { readBatteries } from './overview.service';
import { MatterEndpointStateService } from './state.service';

/** Nodes read per resource; a resource with more lists the first ones. */
export const MAX_NODES = 500;

interface Use {
  endpointIds: Set<number>;
  flows: MatterResourceFlowUse[];
}

/** The flow editor of the node's flow, with the node selected. */
export function flowHref(node: Pick<PluginFlowNodeReference, 'id' | 'resourceId' | 'flowId'>): string {
  const flow = node.flowId === null ? '' : `/${node.flowId}`;
  return `/resources/${node.resourceId}/flows${flow}?node=${encodeURIComponent(node.id)}`;
}

/** The resource's Matter flow nodes grouped by the Matter node ID they name, in node order. */
export function usesByNode(nodes: readonly PluginFlowNodeReference[]): Map<string, Use> {
  const uses = new Map<string, Use>();
  for (const node of nodes) {
    const nodeId = node.data.nodeId;
    if (typeof nodeId !== 'string' || nodeId === '') continue;
    const use = uses.get(nodeId) ?? { endpointIds: new Set<number>(), flows: [] };
    // The control node names several parts, the state and event nodes one, the health node none.
    const parts = Array.isArray(node.data.endpointIds) ? node.data.endpointIds : [node.data.endpointId];
    for (const id of parts) if (Number.isInteger(id)) use.endpointIds.add(id as number);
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

/** The tile's view of a battery row: what its attention item and the drawer show. */
const resourceBattery = ({
  endpointId,
  name,
  percent,
  chargeLevel,
  attention,
}: BatteryOverviewRow): MatterResourceBattery => ({
  endpointId,
  name,
  percent,
  chargeLevel,
  attention,
});

function liveDevice(live: LiveNode, use: Use, batteries: BatteryOverviewRow[]): MatterResourceDevice {
  const facts = factsOf(live.node);
  const health = healthView(live.health);
  return {
    nodeId: live.node.nodeId,
    name: facts.nodeLabel || facts.productName || `Matter ${live.node.nodeId}`,
    productName: facts.productName,
    vendorName: facts.vendorName,
    health: { state: health.state, since: health.since, lastContactAt: health.lastContactAt, fault: health.fault },
    batteries: batteries.map(resourceBattery),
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
      typePrefix: MATTER_NODE_TYPE_PREFIX,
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
    const batteries = await readBatteries(this.states, present);
    return {
      ...empty,
      devices: present.map((live, index) => liveDevice(live, uses.get(live.node.nodeId) as Use, batteries[index])),
      missing: [...uses.entries()]
        .filter(([nodeId]) => !fabric.has(nodeId))
        .map(([nodeId, use]) => ({ nodeId, flows: use.flows })),
    };
  }
}
