import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LICENSE_SERVER_PROTOCOL_VERSION } from '@attraccess/license-server-protocol';
import { ClusterService } from '../cluster/cluster.service';
import { resolveAppVersion } from '../config/app.config';
import { SettingsService } from '../settings/settings.service';
import { LicenseServerHttpError, LicenseServerClient } from './license-server.client';
import { licenseServerSettings } from './license-server.config';
import {
  LICENSE_SERVER_LEADER_LOCK,
  type LicenseServerLeaderLease,
  type LicenseServerLeaderLock,
} from './license-server-leader-lock.port';
import { LicenseServerStateService, type LicenseServerCredentials } from './license-server-state.service';
import { ManagedLicenseKeysService } from './managed-license-keys.service';
import { TelemetryReporter } from './telemetry-reporter.service';
import type { LicenseServerStatusDto } from './license-server-status.dto';

export const LICENSE_SERVER_TIMING = {
  /** How often a node that is not the leader tries to become it. */
  electionMs: 30_000,
  /** Between sync attempts while the server cannot be reached; doubles up to `maxRetryMs`. */
  initialRetryMs: 30_000,
  maxRetryMs: 60 * 60_000,
  /** The fallback sync, in case an event got lost. */
  syncIntervalMs: 60 * 60_000,
  /** Event stream reconnects. */
  initialReconnectMs: 15_000,
  maxReconnectMs: 15 * 60_000,
  /** A stream open this long counts as healthy: its next reconnect starts from the short delay again. */
  healthyStreamMs: 60_000,
  syncNowTimeoutMs: 30_000,
};

const SYNC_NOW_MESSAGE = 'license-server.sync-now';

/**
 * Registers this instance at the license server, syncs its managed license keys and holds the event stream. Runs only
 * on the node that holds the leader lock; a node that loses the lock stops at once and another takes over. Never
 * delays startup: everything starts in the background after the application is up, and a server that cannot be reached
 * leaves the last state in place.
 */
@Injectable()
export class LicenseServerSyncService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(LicenseServerSyncService.name);
  private readonly cluster: ClusterService;
  private lease: LicenseServerLeaderLease | null = null;
  private leading = false;
  private stopped = false;
  /** Bumped whenever leadership starts or ends, so work of an earlier term notices it is obsolete. */
  private term = 0;
  private electionTimer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private waiting: { timer: NodeJS.Timeout; resolve: () => void } | null = null;
  private streamAbort: AbortController | null = null;
  private streamOpen = false;
  private queue: Promise<unknown> = Promise.resolve();
  private syncQueued = false;
  private lastLoggedError: string | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    private readonly client: LicenseServerClient,
    private readonly state: LicenseServerStateService,
    private readonly managedKeys: ManagedLicenseKeysService,
    private readonly telemetry: TelemetryReporter,
    @Inject(LICENSE_SERVER_LEADER_LOCK) private readonly lock: LicenseServerLeaderLock,
    @Optional() cluster?: ClusterService,
  ) {
    this.cluster = cluster ?? ClusterService.local();
  }

  onApplicationBootstrap(): void {
    if (!licenseServerSettings(this.config).enabled) return;
    if (this.cluster.enabled) {
      this.cluster.bus.handle(SYNC_NOW_MESSAGE, async () => {
        if (!this.leading) throw new Error('This node does not hold the license server lock');
        await this.syncCycle();
        return {};
      });
    }
    // In the background: startup never waits for the license server.
    this.electionTimer = setTimeout(() => void this.elect(), 0);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.stopLeading();
    if (this.electionTimer) clearTimeout(this.electionTimer);
    await this.lease?.release().catch(() => undefined);
    this.lease = null;
  }

  /** The state every node reports; read from the database. */
  async getStatus(): Promise<LicenseServerStatusDto> {
    const settings = licenseServerSettings(this.config);
    const [state, credentials] = await Promise.all([this.state.getState(), this.state.getCredentials()]);
    return {
      enabled: settings.enabled,
      telemetryEnabled: settings.telemetryEnabled,
      serverUrl: settings.url,
      instanceId: credentials?.instanceId ?? null,
      connection: settings.enabled ? state.connection : 'disabled',
      lastSyncAt: state.lastSyncAt ?? null,
      lastError: state.lastError ?? null,
      lastErrorAt: state.lastErrorAt ?? null,
      keyListVersion: state.keyListVersion,
    };
  }

  /** "Sync now": runs on the leader, or is handed to it. Returns the resulting status. */
  async syncNow(): Promise<LicenseServerStatusDto> {
    if (!licenseServerSettings(this.config).enabled) return this.getStatus();
    if (this.leading) {
      await this.syncCycle();
      return this.getStatus();
    }
    const leaderId = (await this.state.getState()).leaderInstanceId;
    if (!this.cluster.enabled || !leaderId || leaderId === this.cluster.instances.id) {
      throw new ServiceUnavailableException('No API node is connected to the license server yet; try again shortly');
    }
    try {
      await this.cluster.bus.request(leaderId, SYNC_NOW_MESSAGE, {}, LICENSE_SERVER_TIMING.syncNowTimeoutMs);
    } catch {
      throw new ServiceUnavailableException('The API node that syncs did not answer; try again shortly');
    }
    return this.getStatus();
  }

  private async elect(): Promise<void> {
    this.electionTimer = null;
    if (this.stopped || this.leading) return;
    try {
      const lease = await this.lock.tryAcquire(() => this.onLeadershipLost());
      if (lease) {
        if (this.stopped) {
          await lease.release();
          return;
        }
        this.lease = lease;
        this.startLeading();
        return;
      }
    } catch (error) {
      this.logger.debug(`Could not try for the license server lock (${(error as Error)?.name}).`);
    }
    this.electionTimer = setTimeout(() => void this.elect(), LICENSE_SERVER_TIMING.electionMs);
    this.electionTimer.unref?.();
  }

  private onLeadershipLost(): void {
    if (!this.leading) return;
    this.logger.warn('Lost the license server lock; another node takes over.');
    this.lease = null;
    this.stopLeading();
    if (!this.stopped) {
      this.electionTimer = setTimeout(() => void this.elect(), LICENSE_SERVER_TIMING.electionMs);
      this.electionTimer.unref?.();
    }
  }

  private startLeading(): void {
    this.leading = true;
    const term = ++this.term;
    void this.state
      .patchState({ leaderInstanceId: this.cluster.instances.id })
      .catch(() => undefined)
      .then(() => this.lead(term));
  }

  private stopLeading(): void {
    this.leading = false;
    this.term++;
    this.streamAbort?.abort();
    this.streamAbort = null;
    this.streamOpen = false;
    if (this.syncTimer) clearInterval(this.syncTimer);
    this.syncTimer = null;
    if (this.waiting) {
      clearTimeout(this.waiting.timer);
      this.waiting.resolve();
      this.waiting = null;
    }
  }

  private isCurrent(term: number): boolean {
    return this.leading && term === this.term;
  }

  private async pause(ms: number): Promise<void> {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        resolve();
      }, ms);
      timer.unref?.();
      this.waiting = { timer, resolve };
    });
  }

  /** Syncs until it works (with backoff), then keeps the fallback timer and the event stream. */
  private async lead(term: number): Promise<void> {
    let delay = LICENSE_SERVER_TIMING.initialRetryMs;
    while (this.isCurrent(term)) {
      if (await this.syncCycle()) break;
      await this.pause(delay);
      delay = Math.min(delay * 2, LICENSE_SERVER_TIMING.maxRetryMs);
    }
    if (!this.isCurrent(term)) return;
    this.syncTimer = setInterval(() => void this.syncCycle(), LICENSE_SERVER_TIMING.syncIntervalMs);
    this.syncTimer.unref?.();
    void this.runEvents(term);
  }

  /** Registers when needed, syncs, and reports telemetry when due. One at a time. Never throws. */
  private syncCycle(onStart?: () => void): Promise<boolean> {
    const run = this.queue.then(() => {
      onStart?.();
      return this.cycle();
    });
    this.queue = run.catch(() => undefined);
    return run;
  }

  /**
   * A sync request that arrives while one is still waiting in the queue adds nothing: that one will see the change.
   * Once a sync has started it may already have fetched the list, so a request then queues the next one.
   */
  private requestSync(): void {
    if (this.syncQueued) return;
    this.syncQueued = true;
    void this.syncCycle(() => (this.syncQueued = false));
  }

  private async cycle(): Promise<boolean> {
    const { url: serverUrl } = licenseServerSettings(this.config);
    try {
      let credentials = await this.state.getCredentials();
      if (!credentials) {
        await this.state.patchState({ connection: 'registering' });
        credentials = await this.register(serverUrl);
      }
      await this.sync(serverUrl, credentials);
      await this.telemetry.reportIfDue(credentials);
      this.lastLoggedError = null;
      await this.state.patchState({
        connection: this.streamOpen ? 'connected-live' : 'idle',
        lastSyncAt: new Date().toISOString(),
        lastError: undefined,
        lastErrorAt: undefined,
      });
      return true;
    } catch (error) {
      await this.failed(error);
      return false;
    }
  }

  private async register(serverUrl: string): Promise<LicenseServerCredentials> {
    const response = await this.client.register(serverUrl, {
      url: (await this.settings.getUrl()) || null,
      version: resolveAppVersion(),
      protocolVersion: LICENSE_SERVER_PROTOCOL_VERSION,
    });
    const credentials = { instanceId: response.instanceId, instanceSecret: response.instanceSecret };
    await this.state.setCredentials(credentials);
    this.logger.log('Registered at the license server.');
    return credentials;
  }

  private async sync(serverUrl: string, credentials: LicenseServerCredentials): Promise<void> {
    const response = await this.client.sync(serverUrl, credentials, {
      url: (await this.settings.getUrl()) || null,
      version: resolveAppVersion(),
      knownKeyListVersion: await this.managedKeys.knownVersion(credentials.instanceId),
    });
    if (!response.changed) return;
    const outcome = await this.managedKeys.applyKeyList(response.keyList, credentials.instanceId);
    if (outcome.applied) await this.state.patchState({ keyListVersion: outcome.version });
  }

  private async failed(error: unknown): Promise<void> {
    const unknownInstance = error instanceof LicenseServerHttpError && error.status === 401;
    const message = unknownInstance
      ? 'The license server does not know this instance; registering again'
      : ((error as Error)?.message ?? 'unknown error');
    if (unknownInstance) {
      // The managed keys stay until a list from the new registration replaces them.
      await this.state.setCredentials(null).catch(() => undefined);
    }
    if (message !== this.lastLoggedError) {
      this.logger.warn(`License server sync failed: ${message}`);
      this.lastLoggedError = message;
    }
    await this.state
      .patchState({
        connection: unknownInstance ? 'registering' : 'unreachable',
        lastError: message,
        lastErrorAt: new Date().toISOString(),
      })
      .catch(() => undefined);
  }

  /** The event stream: `keys-changed` triggers a sync. Reconnects with backoff while this node leads. */
  private async runEvents(term: number): Promise<void> {
    let delay = LICENSE_SERVER_TIMING.initialReconnectMs;
    while (this.isCurrent(term)) {
      const credentials = await this.state.getCredentials().catch(() => null);
      const { url: serverUrl } = licenseServerSettings(this.config);
      const abort = new AbortController();
      this.streamAbort = abort;
      let openedAt: number | null = null;
      try {
        // Without credentials (the server forgot this instance) there is no stream: register again instead of waiting
        // for the hourly sync.
        if (!credentials) this.requestSync();
        else {
          await this.client.listen(
            serverUrl,
            credentials,
            {
              onOpen: () => {
                openedAt = Date.now();
                this.streamOpen = true;
                // An open stream shows the server is reachable again.
                void this.state
                  .patchState({ connection: 'connected-live', lastError: undefined, lastErrorAt: undefined })
                  .catch(() => undefined);
                // Changes announced before the stream opened were never heard: catch up once.
                this.requestSync();
              },
              onKeysChanged: () => this.requestSync(),
            },
            abort.signal,
          );
        }
      } catch (error) {
        if (!this.isCurrent(term)) return;
        if (error instanceof LicenseServerHttpError && error.status === 401) this.requestSync();
        else {
          // The next sync can be an hour away: tell what the stream found out, not "connected" until then.
          this.streamOpen = false;
          await this.failed(error);
        }
      }
      if (this.streamOpen) {
        this.streamOpen = false;
        if (this.isCurrent(term)) await this.state.patchState({ connection: 'idle' }).catch(() => undefined);
      }
      if (!this.isCurrent(term)) return;
      const healthy = openedAt !== null && Date.now() - openedAt >= LICENSE_SERVER_TIMING.healthyStreamMs;
      if (healthy) delay = LICENSE_SERVER_TIMING.initialReconnectMs;
      await this.pause(delay);
      delay = Math.min(delay * 2, LICENSE_SERVER_TIMING.maxReconnectMs);
    }
  }
}
