// Battery notices (ATT-1548): low, critical, replacement needed and charging fault, in-app and by email, to everyone who
// may see Matter devices (D4). What was sent is stored before sending, so a restart or a repeated report sends nothing
// twice (D5); an unreachable or stale device sends nothing.
import type { DeviceStatePayload } from '@attraccess/matter-contract';
import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { ATTRIBUTE, CHARGE_LEVELS, CLUSTER, type CapabilityState } from '../../shared/profiles';
import { PLUGIN_CONTEXT } from '../plugin-context';
import { matterStorage, type BatteryNoticeRow } from '../plugin-storage/access';
import { MATTER_DEVICES_MANAGE, MATTER_DEVICES_READ } from '../permission-keys';
import { deviceNameOf, MatterDeviceReadService, type LiveNode } from '../devices/live.service';
import { MatterObservedValues } from '../devices/observed.service';
import { MatterEndpointStateService } from '../devices/state.service';
import { nodeKey } from '../devices/subject';
import { decide, NO_NOTICES, type BatteryNotice, type BatteryReading, type NoticeState } from './decision';
import { BATTERY_CATEGORY, noticeText, percentText, templateId, type Lang } from './messages';
import { MatterBatterySettingsService } from './settings.service';

/** The Power Source attributes the decision reads (`readingOf`): a report of any other changes nothing it sends. */
const JUDGED_ATTRIBUTES: ReadonlySet<number> = new Set([
  ATTRIBUTE.powerSource.batPercentRemaining,
  ATTRIBUTE.powerSource.batChargeLevel,
  ATTRIBUTE.powerSource.batReplacementNeeded,
  ATTRIBUTE.powerSource.activeBatChargeFaults,
]);
/** Only a node that is alive reports a battery worth notifying about. */
const ALIVE: ReadonlySet<string> = new Set(['reachable', 'sleeping']);
const NOTICE_FIELDS = [
  'warningSent',
  'criticalSent',
  'replacementSent',
  'faultSent',
  'lastPercent',
  'replacedAt',
] as const;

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

const sameState = (a: NoticeState, b: NoticeState) => NOTICE_FIELDS.every((field) => a[field] === b[field]);

const languageOf = (locale: string | null | undefined): Lang => (locale?.toLowerCase().startsWith('de') ? 'de' : 'en');

/** `<fabricId>:<nodeId>:<endpointId>`, the key of a battery's notices. */
const noticeKey = (fabricId: string, nodeId: string, endpointId: number) =>
  `${nodeKey(fabricId, nodeId)}:${endpointId}`;

/** The endpoint a notice key names, or null when it is not one. */
function endpointOfKey(key: string): { fabricId: string; nodeId: string; endpointId: number } | null {
  const [endpoint, nodeId, ...fabric] = key.split(':').reverse();
  const endpointId = Number(endpoint);
  if (!Number.isSafeInteger(endpointId) || !nodeId || fabric.length === 0) return null;
  return { fabricId: fabric.reverse().join(':'), nodeId, endpointId };
}

@Injectable()
export class MatterBatteryNotifier implements OnModuleInit {
  /** Endpoint → the tail of its evaluations: reports of one endpoint are judged in order. */
  private readonly queues = new Map<string, Promise<void>>();
  /** Endpoint → its evaluation that has not started yet: a later report joins it, as it reads the device anew. */
  private readonly waiting = new Map<string, Promise<void>>();

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(MatterDeviceReadService) private readonly reads: MatterDeviceReadService,
    @Inject(MatterEndpointStateService) private readonly states: MatterEndpointStateService,
    @Inject(MatterObservedValues) private readonly observed: MatterObservedValues,
    @Inject(MatterBatterySettingsService) private readonly settings: MatterBatterySettingsService,
  ) {}

  /** The stored "last replaced" of every battery, so the device page shows it before the battery next reports. */
  async onModuleInit(): Promise<void> {
    try {
      const rows = await matterStorage(this.context).tables.batteryNotices.find({
        where: { replacedAt: { ne: null } },
      });
      for (const row of rows) {
        const endpoint = endpointOfKey(row.endpoint);
        if (!endpoint || !row.replacedAt) continue;
        const { fabricId, nodeId, endpointId } = endpoint;
        // A battery judged meanwhile already shows what it found.
        if (this.observed.activity(fabricId, nodeId, endpointId)?.batteryReplacedAt !== undefined) continue;
        this.observed.noteBatteryReplaced(fabricId, nodeId, endpointId, row.replacedAt);
      }
    } catch {
      this.context.logger.warn?.('The last battery replacements could not be read.');
    }
  }

  /**
   * A report arrived: when it can change a battery notice, judge the endpoint's battery again. Reports that arrive
   * before that judgement starts join it. Never throws into the ingestion.
   */
  evaluate(payload: DeviceStatePayload): Promise<void> {
    if (payload.clusterId !== CLUSTER.powerSource || !JUDGED_ATTRIBUTES.has(payload.attributeId) || payload.fault) {
      return Promise.resolve();
    }
    const key = noticeKey(payload.fabricId ?? '', payload.nodeId, payload.endpointId);
    const waiting = this.waiting.get(key);
    if (waiting) return waiting;
    const run: Promise<void> = (this.queues.get(key) ?? Promise.resolve())
      .then(() => {
        if (this.waiting.get(key) === run) this.waiting.delete(key);
        return this.judge(key, payload.nodeId, payload.endpointId);
      })
      .catch(() => this.context.logger.warn?.('A Matter battery could not be checked for notifications.'));
    this.waiting.set(key, run);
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
    const { next, send } = await matterStorage(this.context).transaction(async (tables) => {
      const row = await tables.batteryNotices.get(key);
      const previous = stateOf(row);
      const result = decide(previous, reading, levels, new Date().toISOString());
      // Nothing changed but the time: nothing to store.
      if (sameState(previous, result.next)) return result;
      await tables.batteryNotices.upsert(
        { endpoint: key, ...result.next, updatedAt: new Date().toISOString() },
        { conflictOn: ['endpoint'], update: [...NOTICE_FIELDS, 'updatedAt'] },
      );
      return result;
    });
    this.observed.noteBatteryReplaced(live.fabricId, nodeId, endpointId, next.replacedAt);
    if (send.length > 0) await this.send(send, live, endpointId, reading);
  }

  /** The recipients by language, looked up once for all notices of one judgement. */
  private async recipients(): Promise<Map<Lang, number[]>> {
    const users = this.context.hostData.users;
    const ids = await users.listIdsWithAnyPermission([MATTER_DEVICES_READ, MATTER_DEVICES_MANAGE]);
    const byLanguage = new Map<Lang, number[]>();
    if (ids.length === 0) return byLanguage;
    const locales = await users.getLocales(ids);
    for (const id of ids) {
      const lang = languageOf(locales.get(id));
      byLanguage.set(lang, [...(byLanguage.get(lang) ?? []), id]);
    }
    return byLanguage;
  }

  private async send(notices: BatteryNotice[], live: LiveNode, endpointId: number, reading: BatteryReading) {
    const byLanguage = await this.recipients();
    const device = deviceNameOf(live, endpointId);
    const nodeId = live.node.nodeId;
    for (const notice of notices) {
      for (const [lang, ids] of byLanguage) {
        const percent = percentText(reading.percent, lang);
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
}
