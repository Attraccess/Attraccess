import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { loadLatestAppliedRevisions } from '../../configuration/latest-applied';
import { PLUGIN_CONTEXT } from '../../controllers/model';
import { WagoService } from '../../controllers/service';
import { operationalWildcardTopic } from '../../protocol/index';
import type { WagoControllerRow } from '../../storage';
import { WagoLiveSamples } from './samples';
import { ServerSubscriptions } from './server-subscriptions';

const REFRESH_EVERY_MS = 60_000;
/** How soon an MQTT server that could not be reached is tried again. */
const RETRY_EVERY_MS = 5_000;

type Sources = { serverIds: ReadonlySet<number>; topic: string };

/** Listens to every claimed controller, and knows which of them exist and what configuration they applied. */
@Injectable()
export class WagoLiveState extends WagoLiveSamples implements OnModuleInit, OnModuleDestroy {
  private readonly servers: ServerSubscriptions;
  private readonly timers: ReturnType<typeof setInterval>[] = [];
  private refreshQueue: Promise<void> = Promise.resolve();
  private stopListening: (() => void) | null = null;
  /** The MQTT server each controller is heard through. */
  private serverIds: ReadonlyMap<number, number> = new Map();
  private prefix = '';
  private destroyed = false;
  /**
   * An MQTT server of the claimed controllers could be reached since the start. It stays so: an outage concerns the
   * controllers of that server only, whose health tells it.
   */
  subscribed = false;
  /** Changes with the controllers, their names and their applied configurations. */
  roster = '';

  constructor(@Inject(PLUGIN_CONTEXT) context: PluginContext, @Inject(WagoService) wago?: WagoService) {
    super(context, wago);
    this.servers = new ServerSubscriptions(
      // Read when used: plugin registration precedes the host's services.
      { subscribe: (...args) => context.mqtt.subscribe(...args) },
      {
        onMessage: (serverId, { topic, payload }) => this.onMessage(serverId, this.prefix, topic, payload),
        onServer: (serverId, error) => this.serverChanged(serverId, error),
      },
    );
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

  /** Returns where to listen. */
  private async reconcile(): Promise<Sources> {
    const settings = await this.storage.settings.get(1);
    const controllers = settings ? await this.storage.controllers.find({ where: { trustState: 'claimed' } }) : [];
    this.forgetOthers(new Set(controllers.map((controller) => controller.id)));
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

  private forgetOthers(controllerIds: ReadonlySet<number>): void {
    for (const ids of [this.offlineControllers, this.unavailableHardware, this.unavailableConfiguration])
      for (const id of ids) if (!controllerIds.has(id)) ids.delete(id);
    for (const known of [this.appliedConfigurations, this.streams])
      for (const id of known.keys()) if (!controllerIds.has(id)) known.delete(id);
  }

  private async loadChannels(controllers: readonly WagoControllerRow[]): Promise<void> {
    const ids = controllers.map((controller) => controller.id);
    const revisions = await loadLatestAppliedRevisions(this.storage.configurationRevisions, ids);
    this.channelCache.clear();
    this.disabledChannelCache.clear();
    for (const revision of revisions) this.cacheChannels(revision);
    const valid = new Map<number, Set<string>>();
    for (const id of ids) {
      if (!this.channelCache.has(id)) this.channelCache.set(id, []);
      valid.set(id, new Set((this.channelCache.get(id) ?? []).map((channel) => channel.id)));
    }
    for (const [key, sample] of this.cache)
      if (!valid.get(sample.controllerId)?.has(sample.channelId)) this.cache.delete(key);
    for (const key of this.reportedFaults.keys()) if (!this.cache.has(key)) this.reportedFaults.delete(key);
  }
}
