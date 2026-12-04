import type { ScadaFeedRecord } from '@attraccess/application-models';
import {
  BeforeApplicationShutdown,
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  Optional,
} from '@nestjs/common';
import { connect } from 'mqtt';
import { ClusterService } from '../../cluster/cluster.service';
import { EncryptionService } from '../../encryption/encryption.service';
import { LicenseService } from '../../license/license.service';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { SCADA_PLUGIN_DATA_STORE, type ScadaPluginDataStore } from '../plugin-data/scada-plugin-data-store.port';
import { ScadaPluginFeeds } from '../plugin-data/scada-plugin-feeds';
import { feedVersion } from '../snapshot/person';
import { effectivePluginCategories } from '../snapshot/plugin-metrics';
import { ScadaSnapshotService } from '../snapshot/scada-snapshot.service';
import type { ScadaSnapshotSource } from '../snapshot/scada-snapshot.types';
import { toDirty, type ScadaChange } from './scada-change';
import { SCADA_FEED_STORE, type ScadaFeedStore } from './scada-feed-store.port';
import { ScadaFeedRunner, type ScadaFeedTarget } from './scada-feed-runner';
import { SCADA_LEADER_LOCK, type ScadaLeaderLock } from './scada-leader-lock.port';
import { scadaLicensed } from './scada-license';
import { SCADA_TIMING, SCADA_TIMING_DEFAULTS, type ScadaTiming } from './scada-timing';

export const SCADA_CHANGED_MESSAGE = 'scada.changed';
export const SCADA_CONFIG_MESSAGE = 'scada.config-changed';
export const SCADA_REBIRTH_MESSAGE = 'scada.rebirth';

/** Changes for other instances are collected this long, so a burst is one cluster message per kind. */
const BROADCAST_WINDOW_MS = 50;

/**
 * The SCADA feeds of this instance: one runner per enabled, licensed feed, whichever instance ends up publishing it.
 * Domain changes reach the publishing instance directly or over the cluster bus; a periodic reconcile re-reads
 * settings, license and the full state.
 */
@Injectable()
export class ScadaFeedManager implements OnApplicationBootstrap, BeforeApplicationShutdown {
  private readonly logger = new Logger('ScadaFeed');
  private readonly runners = new Map<number, ScadaFeedRunner>();
  private readonly timing: ScadaTiming;
  private readonly outbox = new Map<ScadaChange['kind'], Set<number>>();
  private outboxTimer: NodeJS.Timeout | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private refreshing: Promise<void> = Promise.resolve();
  /** Whether any instance may be publishing: without an enabled feed, changes are not broadcast. */
  private anyFeed = false;
  private shuttingDown = false;

  constructor(
    @Inject(SCADA_FEED_STORE) private readonly feeds: ScadaFeedStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    @Inject(SCADA_LEADER_LOCK) private readonly lock: ScadaLeaderLock,
    private readonly snapshots: ScadaSnapshotService,
    private readonly encryption: EncryptionService,
    private readonly license: LicenseService,
    private readonly cluster: ClusterService,
    @Inject(SCADA_PLUGIN_DATA_STORE) private readonly pluginData: ScadaPluginDataStore,
    private readonly pluginFeeds: ScadaPluginFeeds,
    @Optional() @Inject(SCADA_TIMING) timing?: Partial<ScadaTiming>,
  ) {
    this.timing = { ...SCADA_TIMING_DEFAULTS, ...timing };
    cluster.bus.on(SCADA_CHANGED_MESSAGE, (payload) => this.deliver(payload as ScadaChange));
    cluster.bus.on(SCADA_CONFIG_MESSAGE, () => this.refresh());
    cluster.bus.on(SCADA_REBIRTH_MESSAGE, (payload) =>
      this.rebirthHere((payload as { mqttServerId: number }).mqttServerId),
    );
    cluster.presence.onReaderConnected((readerId) => this.deliver({ kind: 'reader', ids: [readerId] }));
    // These two run on one instance only, so the others are told.
    cluster.presence.onReaderDisconnected((readerId) => this.changed({ kind: 'reader', ids: [readerId] }));
    cluster.presence.onReaderLost((readerId) => this.changed({ kind: 'reader', ids: [readerId] }));
  }

  onApplicationBootstrap(): void {
    // Not awaited: a feed never delays the start of the API.
    void this.refresh();
    this.reconcileTimer = setInterval(() => void this.reconcile(), this.timing.reconcileMs);
    this.reconcileTimer.unref?.();
  }

  /** Every published feed sends its NDEATH while the database is still there. */
  async beforeApplicationShutdown(): Promise<void> {
    this.shuttingDown = true;
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    if (this.outboxTimer) clearTimeout(this.outboxTimer);
    await this.refreshing;
    await Promise.all([...this.runners.values()].map((runner) => runner.stop()));
    this.runners.clear();
  }

  /** Something the feeds publish changed on this instance. */
  changed(change: ScadaChange): void {
    this.deliver(change);
    if (!this.cluster.enabled || !this.anyFeed) return;
    const ids = this.outbox.get(change.kind) ?? new Set<number>();
    change.ids.forEach((id) => ids.add(id));
    this.outbox.set(change.kind, ids);
    this.outboxTimer ??= setTimeout(() => this.sendOutbox(), BROADCAST_WINDOW_MS);
  }

  /** Something changed that every instance notices by itself: only this instance's runners are told. */
  changedHere(change: ScadaChange): void {
    this.deliver(change);
  }

  /** A feed's settings or its server changed: every instance re-reads them. */
  async configChanged(): Promise<void> {
    void this.cluster.bus.broadcast(SCADA_CONFIG_MESSAGE, {});
    await this.refresh();
  }

  requestRebirth(mqttServerId: number): void {
    this.rebirthHere(mqttServerId);
    void this.cluster.bus.broadcast(SCADA_REBIRTH_MESSAGE, { mqttServerId });
  }

  async reconcile(): Promise<void> {
    await this.refresh();
    this.deliver({ kind: 'all', ids: [] });
    await this.sweepPluginValues();
  }

  /** Starts, updates and stops runners to match the settings and the license. */
  refresh(): Promise<void> {
    this.refreshing = this.refreshing
      .then(() => this.applySettings())
      .catch((error: Error) => this.logger.warn(`Could not read the SCADA feed settings: ${error.message}`));
    return this.refreshing;
  }

  private async applySettings(): Promise<void> {
    if (this.shuttingDown) return;
    const enabled = await this.feeds.listEnabled();
    // Every instance comes here after a change, also by way of the reconcile: its plugins hear of it.
    void this.pluginFeeds.refresh();
    this.anyFeed = enabled.length > 0;
    const targets = new Map<number, ScadaFeedTarget>();
    if (this.anyFeed && (await this.isLicensed())) {
      const servers = new Map(
        (await this.servers.listServers()).map((server) => [
          server.id,
          {
            ...server,
            password: server.password ? (this.encryption.decryptIfEncrypted(server.password) ?? server.password) : null,
          },
        ]),
      );
      for (const feed of enabled) {
        const server = servers.get(feed.mqttServerId);
        if (server) targets.set(feed.mqttServerId, { feed, server });
      }
    }
    const work: Promise<void>[] = [];
    for (const [id, runner] of this.runners) {
      if (targets.has(id)) continue;
      this.runners.delete(id);
      work.push(runner.stop());
    }
    for (const [id, target] of targets) {
      const existing = this.runners.get(id);
      if (existing) {
        work.push(existing.update(target));
        continue;
      }
      const runner = this.createRunner(target);
      this.runners.set(id, runner);
      work.push(runner.start());
    }
    await Promise.all(work);
  }

  /** A failure that is not about the license (the database is away) keeps the feeds as they are. */
  private isLicensed(): Promise<boolean> {
    return scadaLicensed(this.license);
  }

  /** Repairs a deletion of an MQTT server whose plugin values were not removed with it (a crash in between). */
  private async sweepPluginValues(): Promise<void> {
    if (this.shuttingDown) return;
    try {
      await this.pluginData.deleteFeedValuesWithoutFeed();
    } catch (error) {
      this.logger.warn(`Could not delete the plugin values of deleted SCADA feeds: ${(error as Error).message}`);
    }
  }

  private createRunner(target: ScadaFeedTarget): ScadaFeedRunner {
    return new ScadaFeedRunner(target, {
      store: this.feeds,
      lock: this.lock,
      connect: (url, options) => connect(url, options),
      source: (feed: ScadaFeedRecord) => this.snapshotSource(feed),
      instanceId: this.cluster.instanceId,
      timing: this.timing,
      logger: this.logger,
    });
  }

  /** Plugin defaults are resolved on every read: a plugin can begin to declare personal metrics at any time. */
  private snapshotSource(feed: ScadaFeedRecord): ScadaSnapshotSource {
    const pseudonymSecret = this.encryption.decrypt(feed.pseudonymSecret);
    const source = async () =>
      this.snapshots.source({
        categories: feed.categories,
        pluginCategories: effectivePluginCategories(feed.pluginCategories, await this.pluginData.contributors()),
        personalData: feed.personalData,
        pluginFeed: { id: feed.mqttServerId, version: feedVersion(pseudonymSecret, feed) },
        pseudonymSecret,
      });
    return {
      full: async () => (await source()).full(),
      partial: async (dirty) => (await source()).partial(dirty),
    };
  }

  private deliver(change: ScadaChange): void {
    const dirty = toDirty(change);
    this.runners.forEach((runner) => runner.markDirty(dirty));
  }

  private rebirthHere(mqttServerId: number): void {
    this.runners.get(mqttServerId)?.rebirth();
  }

  private sendOutbox(): void {
    this.outboxTimer = null;
    for (const [kind, ids] of this.outbox) {
      void this.cluster.bus.broadcast(SCADA_CHANGED_MESSAGE, { kind, ids: [...ids] } satisfies ScadaChange);
    }
    this.outbox.clear();
  }
}
