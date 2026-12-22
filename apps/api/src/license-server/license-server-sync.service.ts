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
import { OnEvent } from '@nestjs/event-emitter';
import { LICENSE_SERVER_PROTOCOL_VERSION } from '@attraccess/license-server-protocol';
import { ClusterService } from '../cluster/cluster.service';
import { resolveAppVersion } from '../config/app.config';
import { APP_URL_CHANGED_EVENT } from '../settings/constants';
import { SERVER_SETTINGS_CHANGED_EVENT, ServerSettingsService } from '../settings/server-settings.service';
import { SettingsService } from '../settings/settings.service';
import { LICENSE_SERVER_REQUEST_TIMEOUT_MS, LicenseServerClient } from './license-server.client';
import { licenseServerSettings } from './license-server.config';
import { describeLicenseServerError, isUnknownInstance } from './license-server-errors';
import {
  LICENSE_SERVER_LEADER_LOCK,
  type LicenseServerLeaderLease,
  type LicenseServerLeaderLock,
} from './license-server-leader-lock.port';
import { LicenseServerStateService, type LicenseServerCredentials } from './license-server-state.service';
import { ManagedLicenseKeysService, type KeyListRejection } from './managed-license-keys.service';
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
  /**
   * Syncs the event stream asks for start at most this often; more requests meanwhile make one sync at the end. Two
   * installations that share credentials but report different URLs would otherwise make the server re-issue keys for
   * each other without pause. The hourly sync and "Sync now" are not held back.
   */
  minEventSyncSpacingMs: 30_000,
  /**
   * "Sync now" handed to the leader: a cycle already running there goes first, and each cycle makes up to three requests
   * (register, sync, telemetry) of up to {@link LICENSE_SERVER_REQUEST_TIMEOUT_MS} each.
   */
  syncNowTimeoutMs: 2 * 3 * LICENSE_SERVER_REQUEST_TIMEOUT_MS + 10_000,
};

const SYNC_NOW_MESSAGE = 'license-server.sync-now';

const REJECTED_LIST_MESSAGES: Record<KeyListRejection, string> = {
  'bad-signature': 'The license server sent a key list with an invalid signature; nothing changed',
  'wrong-instance': 'The license server sent the key list of another instance; nothing changed',
  'not-newer': 'The license server sent a key list that is not newer than the applied one; nothing changed',
  invalid: 'The license server sent a malformed key list; nothing changed',
};

/**
 * A delay spread over its upper half, so API nodes and installations that failed together do not all try again at the
 * same moment.
 */
export function withJitter(ms: number, random: () => number = Math.random): number {
  return Math.round(ms * (0.5 + random() / 2));
}

/** This node lost the leader lock while a cycle ran: the rest of the cycle is left to the new leader. */
class LeadershipLost extends Error {}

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
  /** The last term in which a cycle succeeded: it ends the startup backoff. */
  private syncedTerm = -1;
  private electionTimer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private waiting: { timer: NodeJS.Timeout; resolve: () => void; endsOnSync: boolean } | null = null;
  private streamAbort: AbortController | null = null;
  private streamOpen = false;
  private started = false;
  /** The connection is turned on: this node leads or takes part in the election. */
  private active = false;
  private queue: Promise<unknown> = Promise.resolve();
  private syncQueued = false;
  private eventSyncTimer: NodeJS.Timeout | null = null;
  private lastEventSyncAt = -Infinity;
  private lastLoggedError: string | null = null;

  constructor(
    private readonly config: ConfigService,
    private readonly settings: SettingsService,
    private readonly client: LicenseServerClient,
    private readonly state: LicenseServerStateService,
    private readonly managedKeys: ManagedLicenseKeysService,
    private readonly telemetry: TelemetryReporter,
    @Inject(LICENSE_SERVER_LEADER_LOCK) private readonly lock: LicenseServerLeaderLock,
    private readonly serverSettings: ServerSettingsService,
    @Optional() cluster?: ClusterService,
  ) {
    this.cluster = cluster ?? ClusterService.local();
  }

  onApplicationBootstrap(): void {
    this.started = true;
    if (this.cluster.enabled) {
      this.cluster.bus.handle(SYNC_NOW_MESSAGE, async () => {
        if (!this.leading) throw new Error('This node does not hold the license server lock');
        await this.syncCycle();
        return {};
      });
    }
    this.followSettings();
  }

  /** Starts or ends the connection when an administrator turns it on or off, on this node or another. */
  @OnEvent(SERVER_SETTINGS_CHANGED_EVENT)
  followSettings(): void {
    if (!this.started || this.stopped) return;
    const { enabled } = licenseServerSettings(this.config);
    if (enabled === this.active) return;
    this.active = enabled;
    if (enabled) {
      // In the background: startup never waits for the license server.
      this.electionTimer = setTimeout(() => void this.elect(), 0);
      return;
    }
    this.stopLeading();
    if (this.electionTimer) clearTimeout(this.electionTimer);
    this.electionTimer = null;
    const lease = this.lease;
    this.lease = null;
    void lease?.release().catch(() => undefined);
  }

  async onApplicationShutdown(): Promise<void> {
    this.stopped = true;
    this.stopLeading();
    if (this.electionTimer) clearTimeout(this.electionTimer);
    await this.lease?.release().catch(() => undefined);
    this.lease = null;
  }

  /**
   * The managed keys are bound to the application URL (the Licenso device id), and the server re-issues them when a
   * sync reports a new one. Sync now, so a restart soon after the change does not meet keys for the old URL.
   */
  @OnEvent(APP_URL_CHANGED_EVENT)
  onAppUrlChanged(): void {
    if (!licenseServerSettings(this.config).enabled) return;
    if (this.leading) {
      this.requestSync();
      return;
    }
    // Without a cluster another node cannot be reached: its hourly sync reports the URL.
    this.handToLeader().catch((error: unknown) =>
      this.logger.debug(`Could not hand the sync after a URL change to the leader (${(error as Error)?.message}).`),
    );
  }

  /** The state every node reports; read from the database. */
  async getStatus(): Promise<LicenseServerStatusDto> {
    const settings = licenseServerSettings(this.config);
    const [state, credentials, managed] = await Promise.all([
      this.state.getState(),
      this.state.getCredentials(),
      this.settings.getManagedLicenseKeyState(),
    ]);
    return {
      enabled: settings.enabled,
      telemetryEnabled: settings.telemetryEnabled,
      serverUrl: settings.url,
      instanceId: credentials?.instanceId ?? null,
      connection: settings.enabled ? state.connection : 'disabled',
      lastSyncAt: state.lastSyncAt ?? null,
      lastError: state.lastError ?? null,
      lastErrorCode: state.lastError ? (state.lastErrorCode ?? 'other') : null,
      lastErrorAt: state.lastErrorAt ?? null,
      // The stored list itself: it stays right after a new registration or a state write that failed.
      keyListVersion: managed?.version ?? 0,
    };
  }

  /** "Sync now": runs on the leader, or is handed to it. Returns the resulting status. */
  async syncNow(): Promise<LicenseServerStatusDto> {
    if (!licenseServerSettings(this.config).enabled) return this.getStatus();
    if (this.leading) await this.syncCycle();
    else await this.handToLeader();
    return this.getStatus();
  }

  private async handToLeader(): Promise<void> {
    const leaderId = (await this.state.getState()).leaderInstanceId;
    if (!this.cluster.enabled || !leaderId || leaderId === this.cluster.instances.id) {
      throw new ServiceUnavailableException('No API node is connected to the license server yet; try again shortly');
    }
    try {
      await this.cluster.bus.request(leaderId, SYNC_NOW_MESSAGE, {}, LICENSE_SERVER_TIMING.syncNowTimeoutMs);
    } catch {
      throw new ServiceUnavailableException('The API node that syncs did not answer; try again shortly');
    }
  }

  private async elect(): Promise<void> {
    this.electionTimer = null;
    if (this.stopped || !this.active || this.leading) return;
    try {
      const lease = await this.lock.tryAcquire(() => this.onLeadershipLost());
      if (lease) {
        // Turned off, or turned off and on again with an election of its own, while this one waited.
        if (this.stopped || !this.active || this.leading) {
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
    this.scheduleElection();
  }

  private scheduleElection(): void {
    if (this.stopped || !this.active) return;
    if (this.electionTimer) clearTimeout(this.electionTimer);
    this.electionTimer = setTimeout(() => void this.elect(), LICENSE_SERVER_TIMING.electionMs);
    this.electionTimer.unref?.();
  }

  private onLeadershipLost(): void {
    if (!this.leading) return;
    this.logger.warn('Lost the license server lock; another node takes over.');
    this.lease = null;
    this.stopLeading();
    if (!this.stopped) this.scheduleElection();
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
    if (this.eventSyncTimer) clearTimeout(this.eventSyncTimer);
    this.eventSyncTimer = null;
    this.endPause();
  }

  private isCurrent(term: number): boolean {
    return this.leading && term === this.term;
  }

  /** Waits `ms`, or less: leadership ending ends every pause, and with `endsOnSync` a successful sync does too. */
  private async pause(ms: number, endsOnSync = false): Promise<void> {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        this.waiting = null;
        resolve();
      }, ms);
      timer.unref?.();
      this.waiting = { timer, resolve, endsOnSync };
    });
  }

  private endPause(): void {
    if (!this.waiting) return;
    clearTimeout(this.waiting.timer);
    this.waiting.resolve();
    this.waiting = null;
  }

  /** Syncs until it works (with backoff), then keeps the fallback timer and the event stream. */
  private async lead(term: number): Promise<void> {
    let delay = LICENSE_SERVER_TIMING.initialRetryMs;
    while (this.isCurrent(term) && this.syncedTerm !== term) {
      if (await this.syncCycle()) break;
      // A "Sync now" that works during the pause ends it, and then the stream starts without another sync.
      if (this.isCurrent(term) && this.syncedTerm !== term) await this.pause(withJitter(delay), true);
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
   * Once a sync has started it may already have fetched the list, so a request then queues the next one. Only the
   * leader syncs.
   */
  private requestSync(): void {
    if (!this.leading || this.syncQueued) return;
    this.syncQueued = true;
    void this.syncCycle(() => (this.syncQueued = false));
  }

  /** A sync the event stream asks for, spaced by {@link LICENSE_SERVER_TIMING.minEventSyncSpacingMs}. */
  private requestEventSync(): void {
    if (!this.leading || this.eventSyncTimer) return;
    const wait = this.lastEventSyncAt + LICENSE_SERVER_TIMING.minEventSyncSpacingMs - Date.now();
    const run = () => {
      this.eventSyncTimer = null;
      this.lastEventSyncAt = Date.now();
      this.requestSync();
    };
    if (wait <= 0) return run();
    this.eventSyncTimer = setTimeout(run, wait);
    this.eventSyncTimer.unref?.();
  }

  private async cycle(): Promise<boolean> {
    const term = this.term;
    if (!this.isCurrent(term)) return false;
    // Checked after every wait: a node that lost the lock must not register, store a list or overwrite the state.
    const stillLeading = () => {
      if (!this.isCurrent(term)) throw new LeadershipLost();
    };
    try {
      // Past every cache: an opt-out saved on another node a moment ago holds for this request already. It ends the
      // connection (followSettings), and with it this term.
      await this.serverSettings.refresh();
      const { url: serverUrl, enabled } = licenseServerSettings(this.config);
      if (!enabled) throw new LeadershipLost();
      let credentials = await this.state.getCredentials();
      stillLeading();
      if (!credentials) {
        await this.state.patchState({ connection: 'registering' });
        stillLeading();
        credentials = await this.register(serverUrl, stillLeading);
      }
      const rejection = await this.sync(serverUrl, credentials, term);
      stillLeading();
      await this.telemetry.reportIfDue(credentials);
      stillLeading();
      // A refused list was logged where it was refused.
      this.lastLoggedError = null;
      const now = new Date().toISOString();
      await this.state.patchState({
        connection: this.streamOpen ? 'connected-live' : 'idle',
        // The server answered: a refused list is an error to show, not a lost connection.
        lastSyncAt: now,
        lastError: rejection ?? undefined,
        lastErrorCode: rejection ? 'rejected-list' : undefined,
        lastErrorAt: rejection ? now : undefined,
      });
      this.synced(term);
      return true;
    } catch (error) {
      if (error instanceof LeadershipLost || !this.isCurrent(term)) return false;
      await this.failed(error);
      return false;
    }
  }

  private synced(term: number): void {
    this.syncedTerm = term;
    if (this.waiting?.endsOnSync) this.endPause();
  }

  private async register(serverUrl: string, stillLeading: () => void): Promise<LicenseServerCredentials> {
    const response = await this.client.register(serverUrl, {
      url: (await this.settings.getStoredUrl()) || null,
      version: resolveAppVersion(),
      protocolVersion: LICENSE_SERVER_PROTOCOL_VERSION,
    });
    // The new leader registers itself; credentials stored now could replace the ones it stores.
    stillLeading();
    const credentials = { instanceId: response.instanceId, instanceSecret: response.instanceSecret };
    await this.state.setCredentials(credentials);
    this.logger.log('Registered at the license server.');
    return credentials;
  }

  /** Fetches and applies the key list. Returns why a list was refused, or null. */
  private async sync(serverUrl: string, credentials: LicenseServerCredentials, term: number): Promise<string | null> {
    const response = await this.client.sync(serverUrl, credentials, {
      url: (await this.settings.getStoredUrl()) || null,
      version: resolveAppVersion(),
      knownKeyListVersion: await this.managedKeys.knownVersion(credentials.instanceId),
    });
    if (!this.isCurrent(term)) throw new LeadershipLost();
    if (!response.changed) return null;
    const outcome = await this.managedKeys.applyKeyList(response.keyList, credentials.instanceId, () =>
      this.isCurrent(term),
    );
    if (!('reason' in outcome)) return null;
    if (outcome.reason === 'superseded') throw new LeadershipLost();
    return REJECTED_LIST_MESSAGES[outcome.reason];
  }

  private async failed(error: unknown): Promise<void> {
    const unknownInstance = isUnknownInstance(error);
    const { code, message: detail } = describeLicenseServerError(error);
    const message = unknownInstance ? 'The license server does not know this instance; registering again' : detail;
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
        lastErrorCode: code,
        lastErrorAt: new Date().toISOString(),
      })
      .catch(() => undefined);
  }

  /** The event stream: `keys-changed` triggers a sync. Reconnects with backoff while this node leads. */
  private async runEvents(term: number): Promise<void> {
    let delay = LICENSE_SERVER_TIMING.initialReconnectMs;
    while (this.isCurrent(term)) {
      const credentials = await this.state.getCredentials().catch(() => null);
      // The lock may have gone while the credentials were read: no stream for an old term.
      if (!this.isCurrent(term)) return;
      const { url: serverUrl } = licenseServerSettings(this.config);
      let openedAt: number | null = null;
      try {
        // Without credentials (the server forgot this instance) there is no stream: register again instead of waiting
        // for the hourly sync.
        if (!credentials) this.requestSync();
        else {
          const abort = new AbortController();
          this.streamAbort = abort;
          await this.client.listen(
            serverUrl,
            credentials,
            {
              onOpen: () => {
                if (!this.isCurrent(term)) return;
                openedAt = Date.now();
                this.streamOpen = true;
                // An open stream shows the server is reachable again; a refused list is still worth showing.
                void this.state
                  .patchState((current) =>
                    current.lastErrorCode === 'rejected-list'
                      ? { connection: 'connected-live' }
                      : {
                          connection: 'connected-live',
                          lastError: undefined,
                          lastErrorCode: undefined,
                          lastErrorAt: undefined,
                        },
                  )
                  .catch(() => undefined);
                // Changes announced before the stream opened were never heard: catch up once.
                this.requestEventSync();
              },
              onKeysChanged: () => {
                if (this.isCurrent(term)) this.requestEventSync();
              },
            },
            abort.signal,
          );
        }
      } catch (error) {
        if (!this.isCurrent(term)) return;
        if (isUnknownInstance(error)) this.requestSync();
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
      await this.pause(withJitter(delay));
      delay = Math.min(delay * 2, LICENSE_SERVER_TIMING.maxReconnectMs);
    }
  }
}
