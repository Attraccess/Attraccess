// The Shelly devices a resource uses (ATT-1556): the devices its own flows name in a Shelly node (`plugin.shelly.*`),
// found through the host's flow node lookup (TRIGGER_FLOWS). Nothing links a device to a resource; a global flow's nodes do not
// count, a switched-off flow's do.
import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { ShellyResourceDevice, ShellyResourceDevices, ShellyResourceFlowUse } from '../../resource-devices-types';
import { DeviceRegistryService } from '../devices/registry/service';
import type { ShellyDevice } from '../devices/registry/storage';
import { SHELLY_NODE_TYPE_PREFIX } from '../flow/node-types';
import { deviceIdOf } from '../flow/selection';
import { ShellyReachabilityService, type ReachabilityResult } from './reachability.service';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

/** Nodes read per resource; a resource with more lists the first ones. */
export const MAX_NODES = 500;

/** The flow editor of the node's flow, with the node selected. */
export function flowHref(node: Pick<PluginFlowNodeReference, 'id' | 'resourceId' | 'flowId'>): string {
  const flow = node.flowId === null ? '' : `/${node.flowId}`;
  return `/resources/${node.resourceId}/flows${flow}?node=${encodeURIComponent(node.id)}`;
}

/** The resource's nodes grouped by the device id they name, in node order. */
export function usesByDevice(nodes: readonly PluginFlowNodeReference[]): Map<number, ShellyResourceFlowUse[]> {
  const uses = new Map<number, ShellyResourceFlowUse[]>();
  for (const node of nodes) {
    const deviceId = deviceIdOf(node.data);
    if (deviceId === null) continue;
    const list = uses.get(deviceId) ?? [];
    list.push({ nodeId: node.id, flowId: node.flowId, flowName: node.flowName, href: flowHref(node) });
    uses.set(deviceId, list);
  }
  return uses;
}

function deviceView(
  device: ShellyDevice,
  probe: ReachabilityResult,
  flows: ShellyResourceFlowUse[],
): ShellyResourceDevice {
  return {
    deviceId: device.id,
    name: device.name,
    model: device.model,
    generation: device.generation,
    ipAddress: device.ipAddress,
    authState: device.authState,
    adminPasswordState: device.adminPasswordState,
    reachability: probe.reachability,
    probeError: probe.error,
    checkedAt: probe.checkedAt,
    flows,
  };
}

@Injectable()
export class ShellyResourceDevicesService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(DeviceRegistryService) private readonly registry: DeviceRegistryService,
    @Inject(ShellyReachabilityService) private readonly reachability: ShellyReachabilityService,
  ) {}

  async list(resourceId: number): Promise<ShellyResourceDevices> {
    const nodes = await this.context.hostData.flows.findNodes({
      typePrefix: SHELLY_NODE_TYPE_PREFIX,
      resourceId,
      orderById: true,
      limit: MAX_NODES,
    });
    // The lookup filters by resource; a node of any other owner (a global flow has none) never counts.
    const uses = usesByDevice(nodes.filter((node) => node.resourceId === resourceId));
    if (uses.size === 0) return { resourceId, devices: [], missing: [] };
    const registered = new Map((await this.registry.list()).map((device) => [device.id, device]));
    const found = [...uses.keys()].flatMap((id) => {
      const device = registered.get(id);
      return device ? [device] : [];
    });
    const probes = await this.reachability.check(found);
    return {
      resourceId,
      devices: found.map((device, index) => deviceView(device, probes[index], uses.get(device.id) ?? [])),
      missing: [...uses.entries()]
        .filter(([id]) => !registered.has(id))
        .map(([deviceId, flows]) => ({ deviceId, flows })),
    };
  }
}
