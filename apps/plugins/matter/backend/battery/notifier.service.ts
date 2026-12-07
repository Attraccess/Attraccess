// Battery notices (ATT-1548): low, critical, replacement needed and charging fault, in-app and by email, to everyone who
// may see Matter devices (D4). What was sent is stored before sending, so a restart or a repeated report sends nothing
// twice (D5); an unreachable or stale device sends nothing.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable } from '@nestjs/common';
import type { CapabilityState } from '../../shared/profiles';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type BatteryNoticeRow } from '../plugin-storage/access';
import { MATTER_DEVICES_MANAGE, MATTER_DEVICES_READ } from '../permission-keys';
import { factsOf, MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterObservedValues } from '../devices/observed.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { nodeKey } from '../devices/subject';
import { decide, NO_NOTICES, type BatteryNotice, type BatteryReading, type NoticeState } from './decision';
import { BATTERY_CATEGORY, noticeText, templateId, type Lang } from './messages';
import { MatterBatterySettingsService } from './settings.service';

/** Power Source (0x002F): every report of it may change the battery. */
export const POWER_SOURCE = 0x002f;
/** Only a node that is alive reports a battery worth notifying about. */
const ALIVE: ReadonlySet<string> = new Set(['reachable', 'sleeping']);
const CHARGE_LEVELS = ['ok', 'warning', 'critical'] as const;

const valueOf = (battery: CapabilityState, key: string) => {
  const value = battery.values.find((candidate) => candidate.key === key);
  return value && value.freshness !== 'stale' ? value.value : null;
};

/** The battery profile's values as the decision reads them. */
export function readingOf(battery: CapabilityState): BatteryReading {
  const percent = valueOf(battery, 'percent');
  const level = valueOf(battery, 'chargeLevel');
  const replacement = valueOf(battery, 'replacementNeeded');
  const fault = valueOf(battery, 'chargingFault');
  return {
    percent: typeof percent === 'number' ? Math.round(percent) : null,
    chargeLevel: CHARGE_LEVELS.find((candidate) => candidate === level) ?? null,
    replacementNeeded: typeof replacement === 'boolean' ? replacement : null,
    chargingFault: typeof fault === 'boolean' ? fault : null,
  };
}

const stateOf = (row: BatteryNoticeRow | null): NoticeState =>
  row
    ? {
        warningSent: row.warningSent,
        criticalSent: row.criticalSent,
        replacementSent: row.replacementSent,
        faultSent: row.faultSent,
        lastPercent: row.lastPercent ?? null,
        replacedAt: row.replacedAt ?? null,
      }
    : NO_NOTICES;

const languageOf = (locale: string | null | undefined): Lang => (locale?.toLowerCase().startsWith('de') ? 'de' : 'en');

/** The name people know the device by: its label, else its product. */
function deviceName(live: LiveNode, endpointId: number): string {
  const endpoint = live.node.endpoints.find((candidate) => candidate.endpointId === endpointId);
  const facts = factsOf(live.node, endpointId);
  return endpoint?.label || facts.nodeLabel || facts.productName || `Matter ${live.node.nodeId}`;
}

@Injectable()
export class MatterBatteryNotifier {
  /** Endpoint → the tail of its evaluations: reports of one endpoint are judged in order. */
  private readonly queues = new Map<string, Promise<unknown>>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly states: MatterEndpointStateService,
    @Inject(MatterObservedValues) private readonly observed: MatterObservedValues,
    @Inject(MatterBatterySettingsService) private readonly settings: MatterBatterySettingsService,
  ) {}

  /** A Power Source report arrived: judge the endpoint's battery again. Never throws into the ingestion. */
  evaluate(payload: DeviceStatePayload): Promise<void> {
    if (payload.clusterId !== POWER_SOURCE || payload.fault) return Promise.resolve();
    const key = `${nodeKey(payload.fabricId ?? '', payload.nodeId)}:${payload.endpointId}`;
    const run = (this.queues.get(key) ?? Promise.resolve())
      .then(() => this.judge(key, payload.nodeId, payload.endpointId))
      .catch(() => this.context.logger.warn?.('A Matter battery could not be checked for notifications.'));
    this.queues.set(key, run);
    void run.finally(() => {
      if (this.queues.get(key) === run) this.queues.delete(key);
    });
    return run;
  }

  private async judge(key: string, nodeId: string, endpointId: number): Promise<void> {
    const live = await this.reads.node(nodeId);
    if (!live.health || !ALIVE.has(live.health.state)) return;
    const view = await this.states.readLive(live, endpointId);
    const battery = view.capabilities.find((capability) => capability.key === 'battery');
    if (!battery) return;
    const levels = await this.settings.levels();
    const reading = readingOf(battery);
    const storage = matterStorage(this.context);
    const { next, send } = await storage.transaction(async (tables) => {
      const result = decide(stateOf(await tables.batteryNotices.get(key)), reading, levels, new Date().toISOString());
      await tables.batteryNotices.upsert(
        { endpoint: key, ...result.next, updatedAt: new Date().toISOString() },
        {
          conflictOn: ['endpoint'],
          update: [
            'warningSent',
            'criticalSent',
            'replacementSent',
            'faultSent',
            'lastPercent',
            'replacedAt',
            'updatedAt',
          ],
        },
      );
      return result;
    });
    this.observed.noteBatteryReplaced(live.fabricId, nodeId, endpointId, next.replacedAt);
    for (const notice of send) await this.send(notice, live, endpointId, reading);
  }

  private async send(notice: BatteryNotice, live: LiveNode, endpointId: number, reading: BatteryReading) {
    const users = this.context.hostData.users;
    const recipients = await users.listIdsWithAnyPermission([MATTER_DEVICES_READ, MATTER_DEVICES_MANAGE]);
    if (recipients.length === 0) return;
    const locales = await users.getLocales(recipients);
    const byLanguage = new Map<Lang, number[]>();
    for (const id of recipients) {
      const lang = languageOf(locales.get(id));
      byLanguage.set(lang, [...(byLanguage.get(lang) ?? []), id]);
    }
    const device = deviceName(live, endpointId);
    const nodeId = live.node.nodeId;
    for (const [lang, ids] of byLanguage) {
      const percent =
        reading.percent !== null ? `${reading.percent}${lang === 'de' ? ' %' : '%'}` : (reading.chargeLevel ?? '?');
      const text = noticeText(notice, lang, { device, percent });
      try {
        await this.context.notifications.dispatch({
          category: BATTERY_CATEGORY,
          recipients: ids,
          title: text.title,
          body: text.body,
          url: `/matter/devices/${nodeId}`,
          severity: 'warning',
          dedupeKey: `matter-battery-${notice}-${live.fabricId}-${nodeId}-${endpointId}`,
          email: {
            template: templateId(notice),
            variables: { device: { name: device, nodeId }, battery: { percent } },
          },
        });
      } catch {
        // At most once: the notice is already marked sent, a failed dispatch is not retried.
        this.context.logger.warn?.('A Matter battery notification could not be sent.');
      }
    }
  }
}
