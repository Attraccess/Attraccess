// What stands out across the fabric (ATT-1548): every battery, lowest first, and every value that is an alarm now. Read
// live from the sidecar for the endpoints that have a battery or a profile with alarms; a device that cannot be read
// is left out rather than failing the page.
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { AlarmOverviewRow, BatteryOverviewRow, DeviceOverviewView, EndpointStateView } from '../../shared/devices';
import { CHARGE_LEVELS, compareCharge, type CapabilityState, type ProfileDefinition } from '../../shared/profiles';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { deviceNameOf, healthView, MatterDeviceReadService, type LiveNode } from './live.service';
import { MatterEndpointStateService } from './state.service';
import { nodeKey } from './subject';

/** Nodes read at once: a large fabric is not asked for everything in one burst. */
const PARALLEL_READS = 4;

const hasAlarms = (definition: ProfileDefinition) => definition.values.some((value) => (value.alarm?.length ?? 0) > 0);

const isBattery = (definition: ProfileDefinition) => definition.key === 'battery';

/** A node and those of its endpoints to read live (the overview: the ones with a battery or a profile with alarms). */
export type EndpointReadTarget = { live: LiveNode; endpointIds: number[] };

/** The node's endpoints with a matched profile that passes `test`. */
export function endpointIdsWhere(live: LiveNode, test: (definition: ProfileDefinition) => boolean): number[] {
  return live.node.endpoints
    .filter((endpoint) => matchProfiles(matchInputOf(endpoint)).some((match) => test(match.definition)))
    .map((endpoint) => endpoint.endpointId);
}

/**
 * The live state of each target's endpoints, in target order and a few nodes at a time. A node's attributes are read
 * once for all of its endpoints; a node that cannot be read has no views, an endpoint that cannot be shown is left out.
 */
export async function readEndpointViews(
  states: MatterEndpointStateService,
  targets: readonly EndpointReadTarget[],
): Promise<EndpointStateView[][]> {
  const result: EndpointStateView[][] = [];
  for (let start = 0; start < targets.length; start += PARALLEL_READS) {
    const batch = targets.slice(start, start + PARALLEL_READS);
    const read = await Promise.allSettled(batch.map((target) => readTarget(states, target)));
    result.push(...read.map((entry) => (entry.status === 'fulfilled' ? entry.value : [])));
  }
  return result;
}

async function readTarget(
  states: MatterEndpointStateService,
  { live, endpointIds }: EndpointReadTarget,
): Promise<EndpointStateView[]> {
  if (endpointIds.length === 0) return [];
  const snapshot = await states.snapshot(live);
  const views = await Promise.allSettled(endpointIds.map((endpointId) => states.readLive(live, endpointId, snapshot)));
  return views.flatMap((view) => (view.status === 'fulfilled' ? [view.value] : []));
}

/** The batteries of each node, in node order (the resource page tile, ATT-1556); a node that cannot be read has none. */
export async function readBatteries(
  states: MatterEndpointStateService,
  nodes: readonly LiveNode[],
): Promise<BatteryOverviewRow[][]> {
  const targets = nodes.map((live) => ({ live, endpointIds: endpointIdsWhere(live, isBattery) }));
  const views = await readEndpointViews(states, targets);
  return views.map((nodeViews, index) =>
    nodeViews.flatMap((view) =>
      view.capabilities
        .filter((capability) => capability.key === 'battery')
        .map((battery) => batteryRow(targets[index].live, view.endpointId, battery, null)),
    ),
  );
}

/** The battery's row, from its normalized values. */
export function batteryRow(
  live: LiveNode,
  endpointId: number,
  battery: CapabilityState,
  replacedAt: string | null,
): BatteryOverviewRow {
  const valueOf = (key: string) => battery.values.find((value) => value.key === key);
  const percent = valueOf('percent')?.value;
  const level = valueOf('chargeLevel')?.value;
  const replacement = valueOf('replacementNeeded')?.value;
  const fault = valueOf('chargingFault')?.value;
  const type = valueOf('type')?.value;
  const lastReplaced = valueOf('lastReplaced')?.value;
  return {
    nodeId: live.node.nodeId,
    endpointId,
    name: deviceNameOf(live, endpointId),
    health: healthView(live.health).state,
    percent: typeof percent === 'number' ? percent : null,
    chargeLevel: CHARGE_LEVELS.find((candidate) => candidate === level) ?? null,
    replacementNeeded: typeof replacement === 'boolean' ? replacement : null,
    chargingFault: typeof fault === 'boolean' ? fault : null,
    batteryType: typeof type === 'string' ? type : null,
    lastReplaced: typeof lastReplaced === 'string' ? lastReplaced : replacedAt,
    attention: battery.values.some((value) => value.attention || value.alarm),
  };
}

/**
 * Lowest charge first: by percentage, a battery reporting only its charge level by that level (`compareCharge`),
 * unknown last; then by name.
 */
export function byCharge(a: BatteryOverviewRow, b: BatteryOverviewRow): number {
  return (
    compareCharge(a, b) ||
    a.name.localeCompare(b.name) ||
    a.nodeId.localeCompare(b.nodeId) ||
    a.endpointId - b.endpointId
  );
}

@Injectable()
export class MatterDeviceOverviewService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly states: MatterEndpointStateService,
  ) {}

  async overview(): Promise<DeviceOverviewView> {
    const nodes = await this.reads.liveNodes();
    const notices = await matterStorage(this.context).tables.batteryNotices.find();
    const replacedAt = new Map(notices.map((row) => [row.endpoint, row.replacedAt ?? null]));
    const targets: EndpointReadTarget[] = nodes
      .map((live) => ({ live, endpointIds: endpointIdsWhere(live, (def) => isBattery(def) || hasAlarms(def)) }))
      .filter((target) => target.endpointIds.length > 0);
    const views = await readEndpointViews(this.states, targets);
    const batteries: BatteryOverviewRow[] = [];
    const alarms: AlarmOverviewRow[] = [];
    views.forEach((nodeViews, index) => {
      const { live } = targets[index];
      for (const view of nodeViews) {
        for (const capability of view.capabilities) {
          if (capability.key === 'battery') {
            const key = `${nodeKey(live.fabricId, live.node.nodeId)}:${view.endpointId}`;
            batteries.push(batteryRow(live, view.endpointId, capability, replacedAt.get(key) ?? null));
            continue;
          }
          alarms.push(...alarmRows(live, view.endpointId, capability));
        }
      }
    });
    return { batteries: batteries.sort(byCharge), alarms };
  }
}

/** The values of a capability that are an alarm now. */
function alarmRows(live: LiveNode, endpointId: number, capability: CapabilityState): AlarmOverviewRow[] {
  return capability.values
    .filter((value) => value.alarm)
    .map((value) => ({
      nodeId: live.node.nodeId,
      endpointId,
      name: deviceNameOf(live, endpointId),
      profileKey: capability.key,
      valueKey: value.key,
      labelKey: value.labelKey,
      value: value.value,
    }));
}
