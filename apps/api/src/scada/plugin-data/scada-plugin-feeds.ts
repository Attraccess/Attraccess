import type { ScadaFeedRecord } from '@attraccess/application-models';
import type { PluginScadaFeed } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { EncryptionService } from '../../encryption/encryption.service';
import { SCADA_FEED_STORE, type ScadaFeedStore } from '../feed/scada-feed-store.port';
import { feedVersion, pseudonym } from '../snapshot/person';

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
  ) {}

  async list(): Promise<PluginScadaFeed[]> {
    return (await this.store.listEnabled()).map((feed) => this.describe(feed, this.secretOf(feed)));
  }

  /** The enabled feed as it is now, if it still has the version the plugin saw. */
  async current(ref: Pick<PluginScadaFeed, 'id' | 'version'>): Promise<PluginScadaFeed | null> {
    return (await this.list()).find((feed) => feed.id === ref.id && feed.version === ref.version) ?? null;
  }

  async pseudonym(ref: Pick<PluginScadaFeed, 'id' | 'version'>, userId: number): Promise<string | null> {
    const feed = await this.store.find(ref.id);
    if (!feed?.enabled) return null;
    const secret = this.secretOf(feed);
    const { personalData, version } = this.describe(feed, secret);
    return personalData === 'pseudonym' && version === ref.version ? pseudonym(secret, userId) : null;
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
        const feeds = await this.list();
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

  private secretOf(feed: ScadaFeedRecord): string {
    return this.encryption.decrypt(feed.pseudonymSecret);
  }

  private describe(feed: ScadaFeedRecord, secret: string): PluginScadaFeed {
    return { id: feed.mqttServerId, personalData: feed.personalData, version: feedVersion(secret, feed.personalData) };
  }
}
