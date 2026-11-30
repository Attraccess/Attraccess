import type { ScadaFeedRecord } from '@attraccess/application-models';
import type { PluginScadaFeed } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../../encryption/encryption.service';
import { LicenseService } from '../../license/license.service';
import { SCADA_FEED_STORE, type ScadaFeedStore } from '../feed/scada-feed-store.port';
import { scadaLicensed } from '../feed/scada-license';
import { feedVersion, pseudonym } from '../snapshot/person';
import type { ScadaPluginFeedRef, ScadaPluginFeedSeen } from './scada-plugin-data-store.port';

interface Watcher {
  pluginName: string;
  listener: (feeds: PluginScadaFeed[]) => void | Promise<void>;
  /** What the listener was last called with. */
  told: string | null;
  /** Calls of one listener run one after the other. */
  calls: Promise<void>;
}

/** What plugins learn about the enabled feeds, so that they can write personal values the way each feed asks. */
@Injectable()
export class ScadaPluginFeeds {
  private readonly logger = new Logger('ScadaPluginFeeds');
  private readonly watchers = new Set<Watcher>();
  private refreshing: Promise<void> = Promise.resolve();

  constructor(
    @Inject(SCADA_FEED_STORE) private readonly store: ScadaFeedStore,
    private readonly encryption: EncryptionService,
    private readonly license: LicenseService,
  ) {}

  /** The enabled feeds. None without the `scada` license module: the feeds publish nothing then either. */
  async list(): Promise<PluginScadaFeed[]> {
    // A license that cannot be checked throws: the plugin sees the failure and can try again.
    return (await scadaLicensed(this.license)) ? this.enabled() : [];
  }

  /** The enabled feed as it is now, if it still has the version the plugin saw. */
  async current(ref: ScadaPluginFeedRef): Promise<ScadaPluginFeedSeen | null> {
    const found = await this.read(ref);
    if (!found) return null;
    const { personalData, personalDataRevision, pseudonymSecret } = found.record;
    return { id: ref.id, version: ref.version, personalData, personalDataRevision, pseudonymSecret };
  }

  async pseudonym(ref: ScadaPluginFeedRef, userId: number): Promise<string | null> {
    const found = await this.read(ref);
    return found?.feed.personalData === 'pseudonym' ? pseudonym(found.secret, userId) : null;
  }

  watch(pluginName: string, listener: Watcher['listener']): () => void {
    const watcher: Watcher = { pluginName, listener, told: null, calls: Promise.resolve() };
    this.watchers.add(watcher);
    void this.refresh();
    return () => void this.watchers.delete(watcher);
  }

  /** Tells every listener whose picture of the feeds is out of date. One read at a time, so none overtakes another. */
  refresh(): Promise<void> {
    this.refreshing = this.refreshing
      .then(async () => {
        if (this.watchers.size === 0) return;
        // A license that cannot be checked throws here: the listeners keep what they were told.
        const feeds = (await scadaLicensed(this.license)) ? await this.enabled() : [];
        for (const watcher of this.watchers) this.tell(watcher, feeds);
      })
      .catch((error: Error) => this.logger.warn(`Could not tell plugins about the SCADA feeds: ${error.message}`));
    return this.refreshing;
  }

  private tell(watcher: Watcher, feeds: PluginScadaFeed[]): void {
    const picture = JSON.stringify(feeds);
    if (watcher.told === picture) return;
    watcher.told = picture;
    watcher.calls = watcher.calls
      .then(() => (this.watchers.has(watcher) ? watcher.listener(feeds.map((feed) => ({ ...feed }))) : undefined))
      .catch((error: unknown) => {
        // Called again at the next reconcile, so a passing failure does not leave a feed without values.
        watcher.told = null;
        this.logger.warn(`Plugin ${watcher.pluginName} could not follow a SCADA feed change: ${String(error)}`);
      });
  }

  private async enabled(): Promise<PluginScadaFeed[]> {
    return (await this.store.listEnabled()).map((feed) => this.describe(feed, this.secretOf(feed)));
  }

  /** One enabled feed, read alone, if it still has the version `ref` names and the license allows the feeds. */
  private async read(ref: ScadaPluginFeedRef) {
    if (!(await scadaLicensed(this.license))) return null;
    const record = await this.store.find(ref.id);
    if (!record?.enabled) return null;
    const secret = this.secretOf(record);
    const feed = this.describe(record, secret);
    return feed.version === ref.version ? { record, secret, feed } : null;
  }

  private secretOf(feed: ScadaFeedRecord): string {
    return this.encryption.decrypt(feed.pseudonymSecret);
  }

  private describe(feed: ScadaFeedRecord, secret: string): PluginScadaFeed {
    return { id: feed.mqttServerId, personalData: feed.personalData, version: feedVersion(secret, feed) };
  }
}
