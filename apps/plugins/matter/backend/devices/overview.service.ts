// What stands out across the fabric (ATT-1548): every battery, lowest first, and every value that is an alarm now. Read
// live from the sidecar for the endpoints that have a battery or a profile with alarms; a device that cannot be read
// is left out rather than failing the page.
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { AlarmOverviewRow, BatteryOverviewRow, DeviceOverviewView } from '../../shared/devices';
import type { CapabilityState, ProfileDefinition } from '../../shared/profiles';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage } from '../plugin-storage/access';
import { matchInputOf } from '../profiles/endpoint-input';
import { matchProfiles } from '../profiles/matching';
import { deviceNameOf, healthView, MatterDeviceReadService, type LiveNode } from './live.service';
import { MatterEndpointStateService } from './state.service';
import { nodeKey } from './subject';

/** Endpoints read at once: a large fabric is not asked for everything in one burst. */
const PARALLEL_READS = 4;
const CHARGE_LEVELS = ['ok', 'warning', 'critical'] as const;

const hasAlarms = (definition: ProfileDefinition) => definition.values.some((value) => (value.alarm?.length ?? 0) > 0);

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
  const description = valueOf('replacementDescription')?.value;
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
    replacementDescription: typeof description === 'string' && description !== '' ? description : null,
    lastReplaced: typeof lastReplaced === 'string' ? lastReplaced : replacedAt,
    attention: battery.values.some((value) => value.attention || value.alarm),
  };
}

/** Lowest charge first; a battery without a percentage after those with one, then by name. */
export function byCharge(a: BatteryOverviewRow, b: BatteryOverviewRow): number {
  if (a.percent !== b.percent) {
    if (a.percent === null) return 1;
    if (b.percent === null) return -1;
    return a.percent - b.percent;
  }
  return a.name.localeCompare(b.name) || a.nodeId.localeCompare(b.nodeId) || a.endpointId - b.endpointId;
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
    const targets = nodes.flatMap((live) =>
      live.node.endpoints
        .filter((endpoint) =>
          matchProfiles(matchInputOf(endpoint)).some(
            (match) => match.definition.key === 'battery' || hasAlarms(match.definition),
          ),
        )
        .map((endpoint) => ({ live, endpointId: endpoint.endpointId })),
    );
    const batteries: BatteryOverviewRow[] = [];
    const alarms: AlarmOverviewRow[] = [];
    for (let start = 0; start < targets.length; start += PARALLEL_READS) {
      const batch = targets.slice(start, start + PARALLEL_READS);
      const read = await Promise.allSettled(
        batch.map(({ live, endpointId }) => this.states.readLive(live, endpointId)),
      );
      read.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const { live, endpointId } = batch[index];
        for (const capability of result.value.capabilities) {
          if (capability.key === 'battery') {
            const key = `${nodeKey(live.fabricId, live.node.nodeId)}:${endpointId}`;
            batteries.push(batteryRow(live, endpointId, capability, replacedAt.get(key) ?? null));
            continue;
          }
          for (const value of capability.values.filter((candidate) => candidate.alarm)) {
            alarms.push({
              nodeId: live.node.nodeId,
              endpointId,
              name: deviceNameOf(live, endpointId),
              profileKey: capability.key,
              valueKey: value.key,
              labelKey: value.labelKey,
              value: value.value,
            });
          }
        }
      });
    }
    return { batteries: batteries.sort(byCharge), alarms };
  }
}
