import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { LAST_WILL_TOPIC } from '../../../shared/capabilities';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../../shared/clock';
import { loadLatestAppliedRevisions } from '../../configuration/latest-applied';
import type { WagoConfigurationSnapshot } from '../../configuration/model';
import { PLUGIN_CONTEXT } from '../../controllers/model';
import { hasFastHeartbeat, STALE_AFTER_MS, staleAfterMs } from '../../controllers/presence';
import { WagoService } from '../../controllers/service';
import {
  CONFIGURATION_PROTOCOL_VERSION,
  normalizeOperationalPrefix,
  operationalWildcardTopic,
} from '../../protocol/index';
import { openWagoStorage, type WagoControllerRow, type WagoStorage } from '../../storage';
import type {
  ChannelSample,
  ControllerConnection,
  LiveChange,
  SampleFreshness,
  SampleQuery,
  ValueChange,
} from './model';
import { ServerSubscriptions } from './server-subscriptions';
import { WagoLiveStore } from './store';

const REFRESH_EVERY_MS = 60_000;
/** How soon an MQTT server that could not be reached is tried again. */
const RETRY_EVERY_MS = 5_000;
/** How long an unchanged fault that a fast-heartbeat runtime repeats every 10 s is not reported again. */
const FAST_REPEAT_REPORT_MS = 25_000;
/** The controller topics the store takes from here; heartbeats are `WagoService`'s. */
const LIVE_TOPICS = ['state', 'measurements', 'faults', LAST_WILL_TOPIC];

type Channel = WagoConfigurationSnapshot['logicalChannels'][number];

type Sources = { serverIds: ReadonlySet<number>; topic: string };

/** Listens to every claimed controller, and says which of the stored values count against what it applied. */
@Injectable()
export class WagoLiveState implements OnModuleInit, OnModuleDestroy {
  private readonly values: WagoLiveStore;
  private readonly stopValues: () => void;
  private readonly servers: ServerSubscriptions;
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private readonly listeners = new Set<(change: LiveChange) => void>();
  private refreshQueue: Promise<void> = Promise.resolve();
  private stopListening: (() => void) | null = null;
  private controllerByHardwareId = new Map<string, { controller: WagoControllerRow; serverId: number }>();
  /** What each claimed controller's runtime says it can do, as its row stores it. */
  private capabilities = new Map<number, string>();
  /** The MQTT server each controller is heard through. */
  private serverIds: ReadonlyMap<number, number> = new Map();
  private appliedConfigurations = new Map<number, { revision: number; contentHash: string }>();
  private channels = new Map<number, Map<string, Channel>>();
  /** The last fault reported per channel, to drop its unchanged repeats. */
  private readonly reportedFaults = new Map<string, { value: string; streamId: string; at: number }>();
  private prefix = '';
  private destroyed = false;
  /**
   * An MQTT server of the claimed controllers could be reached since the start. It stays so: an outage concerns the
   * controllers of that server only, whose health tells it.
   */
  subscribed = false;
  /** Changes with the controllers, their names and their applied configurations. */
  roster = '';

  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(WagoService) private readonly wago?: WagoService,
  ) {
    this.values = wago?.values ?? new WagoLiveStore((message) => context.logger.warn(message));
    this.values.staleAfter = (controllerId) => staleAfterMs(this.capabilities.get(controllerId));
    this.stopValues = this.values.onChange((change) => this.forward(change));
    this.servers = new ServerSubscriptions(
      // Read when used: plugin registration precedes the host's services.
      { subscribe: (...args) => context.mqtt.subscribe(...args) },
      {
        onMessage: (serverId, { topic, payload }) => this.onMessage(serverId, topic, payload),
        onServer: (serverId, error) => this.serverChanged(serverId, error),
      },
    );
  }

  // Plugin registration precedes the host storage; open the tables only when used.
  private get storage(): WagoStorage {
    return openWagoStorage(this.context);
  }

  /** Called at once and in order for every change; the returned function ends it. */
  onChange(listener: (change: LiveChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  async onModuleInit(): Promise<void> {
    // Does not wait for the MQTT servers: one that never answers must not hold up the start.
    const { answered } = await this.takeOver();
    void answered;
    this.stopListening = this.wago?.onControllersChanged(() => this.refreshInBackground()) ?? null;
    this.timers.push(
      // A missed change is caught up with periodically.
      setInterval(() => this.refreshInBackground(), REFRESH_EVERY_MS),
      setInterval(() => this.servers.retryFailed(), RETRY_EVERY_MS),
    );
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.stopValues();
    this.stopListening?.();
    this.timers.splice(0).forEach((timer) => clearInterval(timer));
    this.servers.stop();
  }

  private refreshInBackground(): void {
    void this.refresh().catch((error) =>
      this.context.logger.warn(`Could not refresh the WAGO subscriptions: ${String(error)}`),
    );
  }

  /**
   * Takes over the claimed controllers and their applied configurations, one refresh after the other. Resolves once
   * every MQTT server answered or failed; the next refresh does not wait for that, as it can take a while.
   */
  async refresh(): Promise<void> {
    const { answered } = await this.takeOver();
    await answered;
  }

  private takeOver(): Promise<{ answered?: Promise<void> }> {
    const next = this.refreshQueue.then(async () => {
      if (this.destroyed) return {};
      const sources = await this.reconcile();
      return this.destroyed ? {} : { answered: this.follow(sources) };
    });
    this.refreshQueue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  /** The MQTT server of the controller could not be reached the last time. */
  brokerFailed(controllerId: number): boolean {
    const serverId = this.serverIds.get(controllerId);
    return serverId !== undefined && this.servers.isFailed(serverId);
  }

  private async follow({ serverIds, topic }: Sources): Promise<void> {
    const answered = this.servers.follow(serverIds, topic);
    this.emit({ controllerId: null });
    await answered;
    this.checkSubscribed();
  }

  private serverChanged(serverId: number, error: unknown): void {
    if (error === null) this.context.logger.log(`Listening to the WAGO controllers of MQTT server ${serverId}.`);
    else this.context.logger.warn(`MQTT server ${serverId} of WAGO controllers does not answer: ${String(error)}`);
    this.checkSubscribed();
    this.emit({ controllerId: null });
  }

  private checkSubscribed(): void {
    if (this.subscribed || !this.servers.working) return;
    this.subscribed = true;
    this.emit({ controllerId: null });
  }

  /** The last sample, whether or not it still counts; null for a disabled channel. */
  read({ controllerId, channelId, category }: SampleQuery): ChannelSample | null {
    const channel = this.channels.get(controllerId)?.get(channelId);
    if (!channel || channel.enabled === false) return null;
    const values = this.values.read(controllerId);
    if (category === 'fault') return values.faults.get(channelId) ?? null;
    if (category === 'measurement')
      return (channel.capabilities.includes('measurement') && values.measurements.get(channelId)) || null;
    const input = channel.capabilities.includes('input') ? values.inputs.get(channelId) : undefined;
    const output = channel.capabilities.includes('output') ? values.outputs.get(channelId) : undefined;
    return (input?.invalidated && output && !output.invalidated ? output : (input ?? output)) ?? null;
  }

  /** The applied configuration tells the controller to leave this channel alone. */
  isDisabled(controllerId: number, channelId: string): boolean {
    return this.channels.get(controllerId)?.get(channelId)?.enabled === false;
  }

  connection(controllerId: number): ControllerConnection {
    const { state, trackingExhausted } = this.values.read(controllerId);
    if (!state) return 'unheard';
    if (trackingExhausted) return 'untracked';
    if (state.connected === false || this.values.connectionLost(controllerId)) return 'offline';
    if (this.connectionStale(controllerId)) return 'stale';
    if (state.hardwareAvailable === false) return 'hardware_unavailable';
    const applied = this.appliedConfigurations.get(controllerId);
    return applied && state.revision === applied.revision && state.contentHash === applied.contentHash
      ? 'current'
      : 'configuration_pending';
  }

  /** The source time of the controller's last state message. */
  heardAt(controllerId: number): string | null {
    return this.values.read(controllerId).state?.timestamp ?? null;
  }

  freshness(sample: ChannelSample): SampleFreshness {
    const { controllerId } = sample;
    const { state, activeStream } = this.values.read(controllerId);
    // Only state is repeated with every heartbeat; an unchanged measurement is re-sent every 30 s.
    const staleAfter = sample.category === 'state' ? staleAfterMs(this.capabilities.get(controllerId)) : STALE_AFTER_MS;
    const stale = this.olderThan(sample.timestamp, staleAfter);
    const offline = state?.connected === false || this.values.connectionLost(controllerId);
    return {
      stale,
      offline,
      connectionStale: this.connectionStale(controllerId),
      available:
        !stale &&
        !sample.invalidated &&
        activeStream === sample.streamId.toLowerCase() &&
        this.connection(controllerId) === 'current',
    };
  }

  private olderThan(timestamp: string | undefined, maxAge: number): boolean {
    const age = timestamp === undefined ? NaN : Date.now() - Date.parse(timestamp);
    return !Number.isFinite(age) || age < -CONTROLLER_CLOCK_TOLERANCE_MS || age > maxAge;
  }

  private connectionStale(controllerId: number): boolean {
    return this.olderThan(
      this.values.read(controllerId).state?.timestamp,
      staleAfterMs(this.capabilities.get(controllerId)),
    );
  }

  private emit(change: LiveChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }

  /** Passes on what concerns a claimed controller and, if it is about a channel, one it reads. */
  private forward({ controllerId, channelId, fault, interrupted }: ValueChange): void {
    if (!this.capabilities.has(controllerId)) return;
    if (interrupted)
      for (const key of this.reportedFaults.keys())
        if (key.startsWith(`${controllerId}:`)) this.reportedFaults.delete(key);
    if (channelId !== undefined) {
      const channel = this.channels.get(controllerId)?.get(channelId);
      if (!channel || channel.enabled === false) return;
      if (fault ? this.repeatsFault(fault) : !channel.capabilities.includes('measurement')) return;
    }
    this.emit({ controllerId, ...(fault ? { fault } : {}) });
  }

  /**
   * A fast-heartbeat runtime repeats a read fault it still has every 10 s. It is reported about every 30 s, as from
   * other runtimes, instead of three times as often.
   */
  private repeatsFault(sample: ChannelSample): boolean {
    if (!hasFastHeartbeat(this.capabilities.get(sample.controllerId))) return false;
    const key = `${sample.controllerId}:${sample.channelId}`;
    // A fault message carries its own timestamp and sequence; it is unchanged when its code and text are.
    const fault = sample.value as { code?: unknown; message?: unknown };
    const value = JSON.stringify([fault.code, fault.message]);
    const last = this.reportedFaults.get(key);
    if (
      last?.value === value &&
      last.streamId === sample.streamId &&
      sample.receivedAt - last.at < FAST_REPEAT_REPORT_MS
    )
      return true;
    this.reportedFaults.set(key, { value, streamId: sample.streamId, at: sample.receivedAt });
    return false;
  }

  private onMessage(serverId: number, topic: string, payload: Buffer): void {
    const root = `${normalizeOperationalPrefix(this.prefix)}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/`;
    if (!topic.startsWith(root)) return;
    const [hardwareId, suffix, extra] = topic.slice(root.length).split('/');
    const entry = this.controllerByHardwareId.get(hardwareId);
    if (extra === undefined && entry?.serverId === serverId && LIVE_TOPICS.includes(suffix))
      this.values.ingest(entry.controller.id, suffix, payload);
  }

  /** Returns where to listen. */
  private async reconcile(): Promise<Sources> {
    const settings = await this.storage.settings.get(1);
    const controllers = settings ? await this.storage.controllers.find({ where: { trustState: 'claimed' } }) : [];
    const claimed = new Set(controllers.map((controller) => controller.id));
    for (const id of this.capabilities.keys()) if (!claimed.has(id)) this.values.forget(id);
    await this.loadChannels(controllers);
    this.roster = JSON.stringify(
      controllers.map(({ id, name }) => [id, name, this.appliedConfigurations.get(id) ?? null]).sort(),
    );
    const controllerByHardwareId = new Map<string, { controller: WagoControllerRow; serverId: number }>();
    for (const controller of controllers) {
      const serverId = controller.mqttServerId ?? settings?.defaultMqttServerId;
      if (serverId) controllerByHardwareId.set(controller.hardwareId, { controller, serverId });
    }
    const servers = [...controllerByHardwareId.values()];
    // Set first: a new subscription may deliver a retained state at once.
    this.controllerByHardwareId = controllerByHardwareId;
    this.capabilities = new Map(controllers.map((controller) => [controller.id, controller.capabilities]));
    this.serverIds = new Map(servers.map(({ controller, serverId }) => [controller.id, serverId]));
    if (settings) this.prefix = settings.operationalPrefix;
    return {
      serverIds: new Set(this.serverIds.values()),
      topic: settings ? operationalWildcardTopic(settings.operationalPrefix) : '',
    };
  }

  private async loadChannels(controllers: readonly WagoControllerRow[]): Promise<void> {
    const ids = controllers.map((controller) => controller.id);
    const revisions = await loadLatestAppliedRevisions(this.storage.configurationRevisions, ids);
    const applied = new Map<number, { revision: number; contentHash: string }>();
    const channels = new Map<number, Map<string, Channel>>();
    for (const { controllerId, revision, contentHash, snapshot } of revisions) {
      try {
        const { logicalChannels } = JSON.parse(snapshot) as WagoConfigurationSnapshot;
        channels.set(controllerId, new Map(logicalChannels.map((channel) => [channel.id, channel])));
        applied.set(controllerId, { revision, contentHash });
      } catch {
        // An unreadable configuration gives the controller no channels.
      }
    }
    this.appliedConfigurations = applied;
    this.channels = channels;
    for (const key of this.reportedFaults.keys()) {
      const [id, ...channel] = key.split(':');
      if (!channels.get(Number(id))?.has(channel.join(':'))) this.reportedFaults.delete(key);
    }
  }
}
