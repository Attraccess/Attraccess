import { randomBytes } from 'node:crypto';
import {
  SCADA_CATEGORIES,
  type MqttServerRecord,
  type ScadaFeedRecord,
  type ScadaFeedSettings,
} from '@attraccess/application-models';
import { BadRequestException, ConflictException, Inject, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AUDIT_RECORDER, AuditActor, AuditDetails, AuditRecorder } from '../../audit/recorder/audit-event';
import { EncryptionService } from '../../encryption/encryption.service';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { SettingsService } from '../../settings/settings.service';
import { ScadaFeedManager } from '../feed/scada-feed.manager';
import { SCADA_FEED_STORE, type ScadaFeedStore } from '../feed/scada-feed-store.port';
import { SCADA_STATUS_STALE_MS } from '../feed/scada-timing';
import { SCADA_PLUGIN_DATA_STORE, type ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { feedVersion } from '../snapshot/person';
import { ScadaFeedDto, ScadaFeedState, ScadaFeedStatusDto, UpdateScadaFeedDto } from './dtos/scada-feed.dto';
import { findScadaFeedConflict } from './find-scada-feed-conflict';
import { defaultEdgeNodeId, defaultFeedSettings } from './scada-feed-defaults';

const MAX_PLUGIN_ENTRIES = 200;

function auditDetails(serverName: string, settings: ScadaFeedSettings): AuditDetails {
  return {
    serverName,
    enabled: settings.enabled ? 1 : 0,
    sparkplugGroupId: settings.groupId,
    edgeNodeId: settings.edgeNodeId,
    primaryHostId: settings.primaryHostId ?? '',
    categories: SCADA_CATEGORIES.filter((category) => settings.categories[category]).join(','),
    disabledPlugins: Object.entries(settings.pluginCategories)
      .filter(([, enabled]) => !enabled)
      .map(([plugin]) => plugin)
      .join(',')
      .slice(0, 256),
    personalData: settings.personalData,
    publishValuesAfterBirth: settings.publishValuesAfterBirth ? 1 : 0,
  };
}

function pluginCategories(value: Record<string, unknown>): Record<string, boolean> {
  const entries = Object.entries(value);
  if (
    entries.length > MAX_PLUGIN_ENTRIES ||
    entries.some(([name, enabled]) => name.length > 214 || typeof enabled !== 'boolean')
  ) {
    throw new BadRequestException('pluginCategories must map plugin names to true or false');
  }
  return Object.fromEntries(entries) as Record<string, boolean>;
}

/** The settings, status and actions of the SCADA feed of one MQTT server. */
@Injectable()
export class ScadaFeedSettingsService {
  private readonly logger = new Logger(ScadaFeedSettingsService.name);

  constructor(
    @Inject(SCADA_FEED_STORE) private readonly feeds: ScadaFeedStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    @Inject(SCADA_PLUGIN_DATA_STORE) private readonly pluginData: ScadaPluginDataStore,
    @Inject(AUDIT_RECORDER) private readonly audit: AuditRecorder,
    private readonly encryption: EncryptionService,
    private readonly settings: SettingsService,
    private readonly manager: ScadaFeedManager,
  ) {}

  async get(mqttServerId: number): Promise<ScadaFeedDto> {
    await this.requireServer(mqttServerId);
    return this.toDto((await this.feeds.find(mqttServerId)) ?? (await this.defaults()));
  }

  /** Every change restarts the edge node session: NDEATH, then new births. */
  async update(mqttServerId: number, dto: UpdateScadaFeedDto, actor: AuditActor): Promise<ScadaFeedDto> {
    const server = await this.requireServer(mqttServerId);
    const stored = await this.feeds.find(mqttServerId);
    const next: ScadaFeedSettings = {
      enabled: dto.enabled,
      groupId: dto.groupId,
      edgeNodeId: dto.edgeNodeId,
      primaryHostId: dto.primaryHostId,
      categories: Object.fromEntries(
        SCADA_CATEGORIES.map((category) => [category, dto.categories[category]]),
      ) as ScadaFeedSettings['categories'],
      pluginCategories: pluginCategories(dto.pluginCategories),
      personalData: dto.personalData,
      publishValuesAfterBirth:
        dto.publishValuesAfterBirth ??
        stored?.publishValuesAfterBirth ??
        defaultFeedSettings(dto.edgeNodeId).publishValuesAfterBirth,
    };
    if (next.enabled) await this.assertNoConflict(server, next);
    const saved = await this.feeds.saveSettings(mqttServerId, next, this.newSecret());
    await this.dropOutdatedPluginValues(saved);
    await this.record(actor, 'mqtt_server.scada_updated', mqttServerId, auditDetails(server.name, next));
    await this.manager.configChanged();
    return this.toDto(saved);
  }

  async status(mqttServerId: number): Promise<ScadaFeedStatusDto> {
    await this.requireServer(mqttServerId);
    const feed = await this.feeds.find(mqttServerId);
    const status = feed?.status ?? null;
    const current = status !== null && Date.now() - new Date(status.updatedAt).getTime() < SCADA_STATUS_STALE_MS;
    if (!feed?.enabled || !status || !current) {
      return {
        state: feed?.enabled ? ScadaFeedState.DISCONNECTED : ScadaFeedState.DISABLED,
        bdSeq: null,
        lastBirthAt: null,
        publishedDevices: 0,
        messagesSent: 0,
        lastError: feed?.enabled ? (status?.lastError ?? null) : null,
      };
    }
    return {
      state: status.state as ScadaFeedState,
      bdSeq: status.bdSeq,
      lastBirthAt: status.lastBirthAt,
      publishedDevices: status.publishedDevices,
      messagesSent: status.messagesSent,
      lastError: status.lastError,
    };
  }

  async rebirth(mqttServerId: number): Promise<void> {
    await this.requireServer(mqttServerId);
    if (!(await this.feeds.find(mqttServerId))?.enabled) {
      throw new ConflictException('The SCADA feed of this server is disabled');
    }
    this.manager.requestRebirth(mqttServerId);
  }

  /** Every pseudonym changes: a SCADA can no longer connect old and new records of a person. */
  async regeneratePseudonymSecret(mqttServerId: number, actor: AuditActor): Promise<void> {
    const server = await this.requireServer(mqttServerId);
    if (await this.feeds.find(mqttServerId)) {
      await this.feeds.setPseudonymSecret(mqttServerId, this.newSecret());
      const feed = await this.feeds.find(mqttServerId);
      if (feed) await this.dropOutdatedPluginValues(feed);
    } else {
      await this.feeds.saveSettings(mqttServerId, await this.defaults(), this.newSecret());
    }
    await this.record(actor, 'mqtt_server.scada_secret_regenerated', mqttServerId, { serverName: server.name });
    await this.manager.configChanged();
  }

  private async assertNoConflict(server: MqttServerRecord, settings: ScadaFeedSettings): Promise<void> {
    const conflict = await findScadaFeedConflict(this.feeds, this.servers, server, settings);
    if (conflict) throw new ConflictException(conflict);
  }

  /**
   * What plugins wrote for the feed under an earlier version is never published again, and may name people: it goes
   * as soon as the version changes. Values of the present version stay, so a save that keeps it loses nothing.
   */
  private async dropOutdatedPluginValues(feed: ScadaFeedRecord): Promise<void> {
    // Best effort: outdated values are never published, and the saved change still needs its audit and restart.
    try {
      const version = feedVersion(this.encryption.decrypt(feed.pseudonymSecret), feed);
      await this.pluginData.deleteFeedValuesOf({ id: feed.mqttServerId, version });
    } catch (error) {
      this.logger.warn(
        `Could not delete outdated plugin values of the SCADA feed of MQTT server ${feed.mqttServerId}: ` +
          `${(error as Error).message}`,
      );
    }
  }

  private newSecret(): string {
    return this.encryption.encrypt(randomBytes(32).toString('hex'));
  }

  private async defaults(): Promise<ScadaFeedSettings> {
    return defaultFeedSettings(defaultEdgeNodeId(await this.settings.getUrl()));
  }

  private async toDto(feed: ScadaFeedSettings | ScadaFeedRecord): Promise<ScadaFeedDto> {
    const plugins = (await this.pluginData.contributors()).map(({ pluginName, hasPersonalMetrics }) => ({
      name: pluginName,
      hasPersonalMetrics,
    }));
    return {
      enabled: feed.enabled,
      groupId: feed.groupId,
      edgeNodeId: feed.edgeNodeId,
      primaryHostId: feed.primaryHostId,
      categories: feed.categories,
      pluginCategories: feed.pluginCategories,
      personalData: feed.personalData,
      publishValuesAfterBirth: feed.publishValuesAfterBirth,
      plugins,
    };
  }

  private async requireServer(mqttServerId: number) {
    const server = await this.servers.findServer(mqttServerId);
    if (!server) throw new NotFoundException(`MQTT server with ID ${mqttServerId} not found`);
    return server;
  }

  private record(
    actor: AuditActor,
    action: 'mqtt_server.scada_updated' | 'mqtt_server.scada_secret_regenerated',
    mqttServerId: number,
    details: AuditDetails,
  ): Promise<unknown> {
    return Promise.resolve(
      this.audit.record({
        domain: 'administration',
        action,
        actor,
        subject: { type: 'mqtt-server', id: mqttServerId },
        details,
      }),
    );
  }
}
