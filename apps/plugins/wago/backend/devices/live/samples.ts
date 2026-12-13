import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { LAST_WILL_TOPIC } from '../../../shared/capabilities';
import { CONTROLLER_CLOCK_TOLERANCE_MS } from '../../../shared/clock';
import { loadLatestAppliedRevisions } from '../../configuration/latest-applied';
import type { WagoConfigurationSnapshot } from '../../configuration/model';
import type { WagoConfigurationRevision } from '../../configuration/revision.entity';
import { hasFastHeartbeat, parseLastWill, STALE_AFTER_MS, staleAfterMs } from '../../controllers/presence';
import type { WagoService } from '../../controllers/service';
import {
  CONFIGURATION_PROTOCOL_VERSION,
  normalizeOperationalPrefix,
  parseOperationalMessage,
  type WagoOperationalMessage,
} from '../../protocol/index';
import { openWagoStorage, type WagoControllerRow, type WagoStorage } from '../../storage';
import {
  FAST_REPEAT_REPORT_MS,
  MAX_CACHE_ENTRIES,
  MAX_RETIRED_STREAMS,
  type ChannelSample,
  type ControllerConnection,
  type LiveChange,
  type OperationalStream,
  type SampleFreshness,
  type SampleQuery,
} from './model';

type Channels = WagoConfigurationSnapshot['logicalChannels'];

/** The last messages of every claimed controller, and which of them still count. Fed by `WagoLiveState`. */
export abstract class WagoLiveSamples {
  protected readonly cache = new Map<string, ChannelSample>();

  protected controllerByHardwareId = new Map<string, { controller: WagoControllerRow; serverId: number }>();

  /** What each controller's runtime says it can do, as its row stores it. */
  protected capabilities = new Map<number, string>();

  protected readonly streams = new Map<number, OperationalStream>();

  protected readonly offlineControllers = new Set<number>();

  protected readonly unavailableHardware = new Set<number>();

  protected readonly unavailableConfiguration = new Set<number>();

  protected readonly appliedConfigurations = new Map<number, { revision: number; contentHash: string }>();

  protected readonly channelCache = new Map<number, Channels>();

  /** IDs of the disabled channels in `channelCache`, kept in step with it so reads need no scan. */
  protected readonly disabledChannelCache = new Map<number, Set<string>>();

  /** The last fault reported per cache key, to drop its unchanged repeats. Pruned together with `cache`. */
  protected readonly reportedFaults = new Map<string, { value: string; streamId: string; at: number }>();

  protected messageQueue: Promise<void> = Promise.resolve();

  private readonly listeners = new Set<(change: LiveChange) => void>();

  constructor(
    protected readonly context: PluginContext,
    protected readonly wago?: WagoService,
  ) {}

  // Plugin registration precedes the host storage; open the tables only when used.
  protected get storage(): WagoStorage {
    return openWagoStorage(this.context);
  }

  /** Called at once and in order for every change; the returned function ends it. */
  onChange(listener: (change: LiveChange) => void): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  protected emit(change: LiveChange): void {
    for (const listener of [...this.listeners]) listener(change);
  }

  /** The last sample, whether or not it still counts; null for a disabled channel. */
  read({ controllerId, channelId, category }: SampleQuery): ChannelSample | null {
    if (this.isDisabled(controllerId, channelId)) return null;
    return this.cache.get(this.cacheKey(controllerId, channelId, category)) ?? null;
  }

  /** The applied configuration tells the controller to leave this channel alone. */
  isDisabled(controllerId: number, channelId: string): boolean {
    return this.disabledChannelCache.get(controllerId)?.has(channelId) ?? false;
  }

  connection(controllerId: number): ControllerConnection {
    const stream = this.streams.get(controllerId);
    if (stream?.stateTimestamp === undefined) return 'unheard';
    if (stream.exhausted) return 'untracked';
    if (this.offlineControllers.has(controllerId)) return 'offline';
    if (this.connectionStale(controllerId)) return 'stale';
    if (this.unavailableHardware.has(controllerId)) return 'hardware_unavailable';
    return this.unavailableConfiguration.has(controllerId) ? 'configuration_pending' : 'current';
  }

  /** The source time of the controller's last state message. */
  heardAt(controllerId: number): string | null {
    const timestamp = this.streams.get(controllerId)?.stateTimestamp;
    return timestamp === undefined ? null : new Date(timestamp).toISOString();
  }

  private connectionStale(controllerId: number): boolean {
    const stateTimestamp = this.streams.get(controllerId)?.stateTimestamp;
    const age = stateTimestamp === undefined ? NaN : Date.now() - stateTimestamp;
    return (
      !Number.isFinite(age) ||
      age < -CONTROLLER_CLOCK_TOLERANCE_MS ||
      age > staleAfterMs(this.capabilities.get(controllerId))
    );
  }

  freshness(sample: ChannelSample): SampleFreshness {
    const { controllerId } = sample;
    const age = Date.now() - Date.parse(sample.timestamp);
    // Only state is repeated with every heartbeat; an unchanged measurement is re-sent every 30 s.
    const staleAfter = sample.category === 'state' ? staleAfterMs(this.capabilities.get(controllerId)) : STALE_AFTER_MS;
    const stale = !Number.isFinite(age) || age < -CONTROLLER_CLOCK_TOLERANCE_MS || age > staleAfter;
    const offline = sample.offline === true || this.offlineControllers.has(controllerId);
    const connectionStale = this.connectionStale(controllerId);
    const stream = this.streams.get(controllerId);
    return {
      stale,
      offline,
      connectionStale,
      available:
        !this.wago?.isRuntimeUpdateRequired(controllerId) &&
        !stale &&
        !offline &&
        !sample.invalidated &&
        stream?.active === sample.streamId &&
        Date.parse(sample.timestamp) >= stream.sampleNotBefore &&
        this.connection(controllerId) === 'current',
    };
  }

  protected cacheKey(controllerId: number, channelId: string, category: string): string {
    return `${controllerId}:${channelId}:${category}`;
  }

  protected invalidate(controllerId: number, category?: ChannelSample['category']): void {
    for (const sample of this.cache.values())
      if (sample.controllerId === controllerId && (!category || sample.category === category))
        sample.invalidated = true;
  }

  protected cacheChannels(revision: WagoConfigurationRevision): Channels {
    const { controllerId } = revision;
    try {
      const channels = (JSON.parse(revision.snapshot) as WagoConfigurationSnapshot).logicalChannels;
      const previous = this.appliedConfigurations.get(controllerId);
      if (previous?.revision !== revision.revision || previous?.contentHash !== revision.contentHash) {
        this.unavailableConfiguration.add(controllerId);
        this.invalidate(controllerId);
      }
      this.appliedConfigurations.set(controllerId, {
        revision: revision.revision,
        contentHash: revision.contentHash,
      });
      this.channelCache.set(controllerId, channels);
      const disabled = new Set(channels.filter((channel) => channel.enabled === false).map((channel) => channel.id));
      this.disabledChannelCache.set(controllerId, disabled);
      for (const [key, sample] of this.cache)
        if (sample.controllerId === controllerId && disabled.has(sample.channelId)) this.cache.delete(key);
      return channels;
    } catch {
      this.channelCache.set(controllerId, []);
      this.disabledChannelCache.delete(controllerId);
      return [];
    }
  }

  protected async channels(controllerId: number): Promise<Channels> {
    const cached = this.channelCache.get(controllerId);
    if (cached) return cached;
    const [revision] = await loadLatestAppliedRevisions(this.storage.configurationRevisions, [controllerId]);
    if (revision) return this.cacheChannels(revision);
    this.channelCache.set(controllerId, []);
    this.disabledChannelCache.delete(controllerId);
    return [];
  }

  protected store(
    controller: WagoControllerRow,
    channelId: string,
    event: WagoOperationalMessage,
    value: unknown,
  ): ChannelSample {
    const sample: ChannelSample = {
      controllerId: controller.id,
      hardwareId: controller.hardwareId,
      channelId,
      category: event.category,
      value,
      timestamp: event.timestamp,
      sequence: event.sequence,
      streamId: event.streamId,
      ...(event.category === 'measurement' ? { unit: event.unit, kind: event.kind } : {}),
      ...(event.category === 'state' ? { revision: event.revision, contentHash: event.contentHash } : {}),
      receivedAt: Date.now(),
      offline: this.offlineControllers.has(controller.id),
      invalidated:
        this.unavailableHardware.has(controller.id) ||
        this.unavailableConfiguration.has(controller.id) ||
        Date.parse(event.timestamp) < (this.streams.get(controller.id)?.sampleNotBefore ?? 0),
    };
    this.cache.set(this.cacheKey(controller.id, channelId, event.category), sample);
    if (this.cache.size > MAX_CACHE_ENTRIES) {
      const oldest = this.cache.keys().next().value as string;
      this.cache.delete(oldest);
      this.reportedFaults.delete(oldest);
    }
    return sample;
  }

  /**
   * A fast-heartbeat runtime repeats a read fault it still has every 10 s. It is reported about every 30 s, as from
   * other runtimes, instead of three times as often.
   */
  private repeatsFault(controller: WagoControllerRow, sample: ChannelSample): boolean {
    if (!hasFastHeartbeat(controller.capabilities)) return false;
    const key = this.cacheKey(sample.controllerId, sample.channelId, sample.category);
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

  /** The broker published the controller's last will: nothing cached from that connection is current any more. */
  private applyLastWill(serverId: number, prefix: string, topic: string, payload: Buffer): void {
    const root = `${normalizeOperationalPrefix(prefix)}/v${CONFIGURATION_PROTOCOL_VERSION}/controllers/`;
    if (!topic.startsWith(root)) return;
    const entry = this.controllerByHardwareId.get(topic.slice(root.length, -LAST_WILL_TOPIC.length - 1));
    const will = parseLastWill(payload);
    if (!entry || entry.serverId !== serverId || !will) return;
    const { id } = entry.controller;
    const stream = this.streams.get(id);
    if (stream?.active.toLowerCase() !== will.streamId || (stream.connection ?? 0) > will.connection) return;
    this.offlineControllers.add(id);
    this.invalidate(id);
    for (const key of this.reportedFaults.keys()) if (key.startsWith(`${id}:`)) this.reportedFaults.delete(key);
    this.emit({ controllerId: id });
  }

  private applyState(
    controller: WagoControllerRow,
    event: Extract<WagoOperationalMessage, { category: 'state' }>,
    eventTime: number,
    stream: OperationalStream,
    channels: Channels,
  ): void {
    const unavailable = () =>
      this.offlineControllers.has(controller.id) ||
      this.unavailableHardware.has(controller.id) ||
      this.unavailableConfiguration.has(controller.id);
    const wasUnavailable =
      unavailable() ||
      (stream.stateTimestamp !== undefined &&
        Date.now() - stream.stateTimestamp > staleAfterMs(controller.capabilities));
    stream.stateTimestamp = eventTime;
    if (event.connected) this.offlineControllers.delete(controller.id);
    else this.offlineControllers.add(controller.id);
    if (event.readiness?.hardwareAvailable === false) this.unavailableHardware.add(controller.id);
    else if (event.readiness?.hardwareAvailable === true) this.unavailableHardware.delete(controller.id);
    const applied = this.appliedConfigurations.get(controller.id);
    if (applied && event.revision === applied.revision && event.contentHash === applied.contentHash)
      this.unavailableConfiguration.delete(controller.id);
    else this.unavailableConfiguration.add(controller.id);
    if (wasUnavailable || unavailable()) {
      stream.sampleNotBefore = Math.max(stream.sampleNotBefore, eventTime);
      this.invalidate(controller.id);
    }
    // A state message is a complete snapshot. Missing values are unavailable, never held as current.
    this.invalidate(controller.id, 'state');
    for (const channel of channels) {
      if (channel.enabled === false) continue;
      const value =
        channel.capabilities.includes('input') && Object.hasOwn(event.inputs ?? {}, channel.id)
          ? event.inputs?.[channel.id]
          : channel.capabilities.includes('output') && Object.hasOwn(event.outputs, channel.id)
            ? event.outputs[channel.id]
            : undefined;
      if (typeof value === 'boolean') this.store(controller, channel.id, event, value);
    }
    this.emit({ controllerId: controller.id });
  }

  private admitEvent(
    controller: WagoControllerRow,
    event: WagoOperationalMessage,
    eventTime: number,
  ): OperationalStream | undefined {
    let stream = this.streams.get(controller.id);
    if (stream?.exhausted) return undefined;
    if (!stream || stream.active !== event.streamId) {
      if (
        event.category !== 'state' ||
        stream?.retired.has(event.streamId) ||
        (stream &&
          (!event.connected || Date.now() - eventTime > STALE_AFTER_MS || eventTime <= stream.latestSourceTime))
      ) {
        this.context.logger.warn(`Ignoring unestablished or retired WAGO stream for ${controller.hardwareId}`);
        return undefined;
      }
      if (stream && stream.retired.size >= MAX_RETIRED_STREAMS) {
        stream.exhausted = true;
        this.invalidate(controller.id);
        this.context.logger.warn(
          `WAGO stream history exhausted for ${controller.hardwareId}; refusing further samples`,
        );
        this.emit({ controllerId: controller.id });
        return undefined;
      }
      const retired = stream?.retired ?? new Set<string>();
      if (stream) retired.add(stream.active);
      stream = {
        active: event.streamId,
        latestSourceTime: eventTime,
        sampleNotBefore: eventTime,
        retired,
        sequences: new Map(),
      };
      this.streams.set(controller.id, stream);
      this.invalidate(controller.id);
    }
    const previous = stream.sequences.get(event.category);
    if (previous !== undefined && event.sequence <= previous) {
      this.context.logger.warn(`Ignoring duplicate or out-of-order WAGO event for ${controller.hardwareId}`);
      return undefined;
    }
    if (previous !== undefined && event.sequence > previous + 1)
      this.context.logger.warn(
        `WAGO event sequence gap for ${controller.hardwareId}: ${previous} to ${event.sequence}`,
      );
    stream.sequences.set(event.category, event.sequence);
    if (event.connection !== undefined) stream.connection = Math.max(stream.connection ?? 0, event.connection);
    stream.latestSourceTime = Math.max(stream.latestSourceTime, eventTime);
    return stream;
  }

  private async processMessage(serverId: number, prefix: string, topic: string, payload: Buffer): Promise<void> {
    if (topic.endsWith(`/${LAST_WILL_TOPIC}`)) return this.applyLastWill(serverId, prefix, topic, payload);
    let parsed: ReturnType<typeof parseOperationalMessage>;
    try {
      parsed = parseOperationalMessage(prefix, topic, payload);
    } catch (error) {
      this.context.logger.warn(`Ignoring invalid WAGO event: ${String(error)}`);
      return;
    }
    if (!parsed) return;
    const { hardwareId, message: event } = parsed;
    const entry = this.controllerByHardwareId.get(hardwareId);
    if (!entry || entry.serverId !== serverId) return;
    const { controller } = entry;
    const eventTime = Date.parse(event.timestamp);
    if (eventTime > Date.now() + CONTROLLER_CLOCK_TOLERANCE_MS) {
      this.context.logger.warn(`Ignoring WAGO event beyond the clock-skew tolerance for ${controller.hardwareId}`);
      return;
    }
    // Resolve configuration before mutating stream/cache state, then process the entire snapshot atomically.
    const channels = await this.channels(controller.id);
    const stream = this.admitEvent(controller, event, eventTime);
    if (!stream) return;
    if (event.category === 'state') this.applyState(controller, event, eventTime, stream, channels);
    else if ('channelId' in event) this.applyChannelMessage(controller, event, channels);
  }

  private applyChannelMessage(
    controller: WagoControllerRow,
    event: Extract<WagoOperationalMessage, { channelId: string }>,
    channels: Channels,
  ): void {
    const channel = channels.find((candidate) => candidate.id === event.channelId);
    if (!channel || channel.enabled === false) return;
    if (event.category === 'fault') {
      const fault = this.store(controller, event.channelId, event, event);
      if (!this.repeatsFault(controller, fault)) this.emit({ controllerId: controller.id, fault });
    } else if (channel.capabilities.includes('measurement')) {
      this.store(controller, event.channelId, event, event.value);
      this.emit({ controllerId: controller.id });
    }
  }

  protected onMessage(serverId: number, prefix: string, topic: string, payload: Buffer): Promise<void> {
    const queued = this.messageQueue
      .catch(() => undefined)
      .then(() => this.processMessage(serverId, prefix, topic, payload));
    this.messageQueue = queued;
    return queued;
  }
}
