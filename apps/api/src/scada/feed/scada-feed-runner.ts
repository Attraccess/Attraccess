import type { MqttServerRecord, ScadaFeedRecord } from '@attraccess/application-models';
import type { LoggerService } from '@nestjs/common';
import { buildMqttConnectionSettings } from '../../mqtt/mqtt-connection-options';
import { EdgeNodeSession, type ScadaMqttConnector } from '../edge/edge-node-session';
import { feedClientId } from './feed-client-id';
import type { ScadaDirty, ScadaSnapshotSource } from '../snapshot/scada-snapshot.types';
import type { ScadaFeedStore } from './scada-feed-store.port';
import type { ScadaLeaderLease, ScadaLeaderLock } from './scada-leader-lock.port';
import type { ScadaTiming } from './scada-timing';

/** The settings a session runs with; a changed fingerprint restarts it. */
export interface ScadaFeedTarget {
  feed: ScadaFeedRecord;
  /** With the password decrypted: its stored form changes on every save, even when the password does not. */
  server: MqttServerRecord;
}

export const feedFingerprint = ({ feed, server }: ScadaFeedTarget): string =>
  JSON.stringify([
    feed.revision,
    server.host,
    server.port,
    server.username,
    server.password,
    server.clientId,
    server.useTls,
    server.caCert,
    server.tlsServername,
    server.tlsInsecure,
  ]);

export interface ScadaFeedRunnerDependencies {
  store: ScadaFeedStore;
  lock: ScadaLeaderLock;
  connect: ScadaMqttConnector;
  source: (feed: ScadaFeedRecord) => ScadaSnapshotSource;
  instanceId: string;
  timing: ScadaTiming;
  logger: LoggerService;
}

/**
 * One enabled feed on this instance. It waits for the lead; while it has it, it keeps one edge node session open,
 * with a new connection (and bdSeq) after every drop. Its steps run one at a time.
 */
export class ScadaFeedRunner {
  private lease: ScadaLeaderLease | null = null;
  private session: EdgeNodeSession | null = null;
  private lockTimer: NodeJS.Timeout | null = null;
  private reconnectTimer: NodeJS.Timeout | null = null;
  private heartbeat: NodeJS.Timeout | null = null;
  private reconnectDelay: number;
  private connectedSince: number | null = null;
  private queue: Promise<void> = Promise.resolve();
  private stopped = false;
  private lastError: string | null = null;
  private statusWrites: Promise<void> = Promise.resolve();

  constructor(
    private target: ScadaFeedTarget,
    private readonly dependencies: ScadaFeedRunnerDependencies,
  ) {
    this.reconnectDelay = dependencies.timing.reconnectMinMs;
  }

  get isLeader(): boolean {
    return this.lease !== null;
  }

  start(): Promise<void> {
    return this.run(() => this.takeLead());
  }

  update(target: ScadaFeedTarget): Promise<void> {
    const changed = feedFingerprint(target) !== feedFingerprint(this.target);
    this.target = target;
    if (!changed) return this.queue;
    return this.run(async () => {
      if (!this.lease) return;
      await this.endSession();
      await this.openSession();
    });
  }

  /** Disconnects with an NDEATH and gives up the lead. */
  stop(): Promise<void> {
    if (this.stopped) return this.queue;
    this.stopped = true;
    this.clearTimers();
    return this.enqueue(async () => {
      // A step that was running when stop was called may have set a timer since.
      this.clearTimers();
      await this.endSession();
      const lease = this.lease;
      if (!lease) return;
      await this.writeStatus();
      this.lease = null;
      await lease.release();
    });
  }

  markDirty(dirty: ScadaDirty): void {
    this.session?.markDirty(dirty);
  }

  rebirth(): void {
    this.session?.rebirth();
  }

  private run(step: () => Promise<void>): Promise<void> {
    return this.enqueue(async () => {
      if (!this.stopped) await step();
    });
  }

  private enqueue(step: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(step).catch((error: Error) => {
      this.lastError = error.message;
      this.dependencies.logger.error(`SCADA feed of MQTT server ${this.target.server.id}: ${error.message}`);
      // A failed step (the database was away) is tried again.
      if (!this.stopped && !this.session) this.scheduleRetry();
    });
    return this.queue;
  }

  private async takeLead(): Promise<void> {
    if (this.lease) return;
    const lease = await this.dependencies.lock.tryAcquire(this.target.server.id, () => this.loseLead());
    if (!lease) {
      this.scheduleLockRetry();
      return;
    }
    // Stopped while the lock answered: give the lead up at once, without a heartbeat or a session.
    if (this.stopped) {
      await lease.release();
      return;
    }
    this.lease = lease;
    this.heartbeat = setInterval(() => void this.writeStatus(), this.dependencies.timing.statusHeartbeatMs);
    this.heartbeat.unref?.();
    await this.openSession();
  }

  /** Another instance may publish already: stop at once, without waiting for queued steps. */
  private loseLead(): void {
    this.dependencies.logger.warn(
      `Lost the lead of the SCADA feed of MQTT server ${this.target.server.id}: publishing stops`,
    );
    this.lease = null;
    this.clearTimers();
    const session = this.session;
    this.session = null;
    void session?.stop();
    this.scheduleLockRetry();
  }

  private async openSession(): Promise<void> {
    if (this.session || !this.lease || this.stopped) return;
    const { feed, server } = this.target;
    const bdSeq = await this.dependencies.store.nextBdSeq(server.id);
    // The lead may have been lost while the database answered.
    if (!this.lease || this.stopped) return;
    const settings = buildMqttConnectionSettings(server, server.password, {
      clientId: feedClientId(server, feed.edgeNodeId),
      clean: true,
      reconnectPeriod: 0,
      resubscribe: false,
    });
    if (settings.tlsVerificationDisabled) {
      this.dependencies.logger.warn(`TLS certificate verification is disabled for MQTT server ${server.id}`);
    }
    const session: EdgeNodeSession = new EdgeNodeSession({
      address: { groupId: feed.groupId, edgeNodeId: feed.edgeNodeId },
      primaryHostId: feed.primaryHostId,
      bdSeq,
      broker: settings,
      source: this.dependencies.source(feed),
      connect: this.dependencies.connect,
      logger: this.dependencies.logger,
      coalesceMs: this.dependencies.timing.coalesceMs,
      publishValuesAfterBirth: feed.publishValuesAfterBirth,
      birthValuesDelayMs: this.dependencies.timing.birthValuesDelayMs,
      onStatus: () => {
        if (this.session !== session) return;
        const { state, lastError } = session.status;
        if (lastError) this.lastError = lastError;
        if (state === 'connected') {
          this.lastError = null;
          this.connectedSince ??= Date.now();
        }
        void this.writeStatus();
      },
      onClosed: () => {
        if (this.session !== session) return;
        this.session = null;
        // Only a connection that lasted starts over quickly: a client that keeps throwing this one off (the same
        // client ID elsewhere) would otherwise get a new birth every second.
        const { reconnectMinMs, reconnectMaxMs } = this.dependencies.timing;
        if (this.connectedSince !== null && Date.now() - this.connectedSince >= reconnectMaxMs) {
          this.reconnectDelay = reconnectMinMs;
        }
        void this.writeStatus();
        this.scheduleRetry();
      },
    });
    this.session = session;
    this.connectedSince = null;
    session.start();
  }

  private async endSession(): Promise<void> {
    const session = this.session;
    this.session = null;
    await session?.stop();
  }

  private scheduleLockRetry(): void {
    if (this.stopped || this.lockTimer) return;
    this.lockTimer = setTimeout(() => {
      this.lockTimer = null;
      void this.run(() => this.takeLead());
    }, this.dependencies.timing.lockRetryMs);
    this.lockTimer.unref?.();
  }

  private scheduleRetry(): void {
    if (this.stopped || this.reconnectTimer) return;
    if (!this.lease) {
      this.scheduleLockRetry();
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      void this.run(() => this.openSession());
    }, this.reconnectDelay);
    this.reconnectTimer.unref?.();
    this.reconnectDelay = Math.min(this.reconnectDelay * 2, this.dependencies.timing.reconnectMaxMs);
  }

  private clearTimers(): void {
    if (this.lockTimer) clearTimeout(this.lockTimer);
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.lockTimer = null;
    this.reconnectTimer = null;
    this.heartbeat = null;
  }

  /** Only the leader writes the status, which every instance reads. Writes keep their order. */
  private writeStatus(): Promise<void> {
    if (!this.lease) return this.statusWrites;
    const status = this.session?.status;
    const record = {
      state: status?.state ?? 'disconnected',
      bdSeq: status?.bdSeq ?? null,
      lastBirthAt: status?.lastBirthAt?.toISOString() ?? null,
      publishedDevices: status?.publishedDevices ?? 0,
      messagesSent: status?.messagesSent ?? 0,
      lastError: status?.lastError ?? this.lastError,
      instanceId: this.dependencies.instanceId,
      updatedAt: new Date().toISOString(),
    } as const;
    this.statusWrites = this.statusWrites
      .then(() => this.dependencies.store.writeStatus(this.target.server.id, record))
      .catch((error: Error) => this.dependencies.logger.warn(`Could not write the SCADA status: ${error.message}`));
    return this.statusWrites;
  }
}
