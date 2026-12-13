import type { PluginContext, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { loadLatestAppliedRevisions } from '../../configuration/latest-applied';
import { PLUGIN_CONTEXT } from '../../controllers/model';
import { WagoService } from '../../controllers/service';
import { operationalWildcardTopic } from '../../protocol/index';
import type { WagoControllerRow } from '../../storage';
import { LiveSubscriptionError } from './model';
import { WagoLiveSamples } from './samples';

const REFRESH_EVERY_MS = 60_000;

/** Listens to every claimed controller, and knows which of them exist and what configuration they applied. */
@Injectable()
export class WagoLiveState extends WagoLiveSamples implements OnModuleInit, OnModuleDestroy {
  private readonly subscriptions: PluginMqttSubscription[] = [];
  private refreshTimer: ReturnType<typeof setInterval> | null = null;
  private refreshQueue: Promise<void> = Promise.resolve();
  private stopListening: (() => void) | null = null;
  private destroyed = false;
  /** The MQTT subscriptions of every claimed controller are in place. */
  subscribed = false;
  /** Changes with the controllers, their names and their applied configurations. */
  roster = '';

  constructor(@Inject(PLUGIN_CONTEXT) context: PluginContext, @Inject(WagoService) wago?: WagoService) {
    super(context, wago);
  }

  async onModuleInit(): Promise<void> {
    try {
      await this.refresh();
    } catch (error) {
      if (!(error instanceof LiveSubscriptionError)) throw error;
      this.context.logger.warn(`Could not subscribe to WAGO controllers during startup: ${String(error.mqttError)}`);
    }
    this.stopListening = this.wago?.onControllersChanged(() => this.refreshInBackground()) ?? null;
    // A lost broker and a missed change are caught up with periodically.
    this.refreshTimer = setInterval(() => this.refreshInBackground(), REFRESH_EVERY_MS);
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    this.stopListening?.();
    if (this.refreshTimer) clearInterval(this.refreshTimer);
    this.subscriptions.splice(0).forEach((subscription) => subscription.unsubscribe());
  }

  private refreshInBackground(): void {
    void this.refresh().catch((error) =>
      this.context.logger.warn(`Could not refresh the WAGO subscriptions: ${String(error)}`),
    );
  }

  /** Takes over the claimed controllers and their applied configurations, one refresh after the other. */
  refresh(): Promise<void> {
    const next = this.refreshQueue.then(() => this.reconcile());
    this.refreshQueue = next.catch(() => undefined);
    return next;
  }

  private async reconcile(): Promise<void> {
    if (this.destroyed) return;
    const settings = await this.storage.settings.get(1);
    const controllers = settings ? await this.storage.controllers.find({ where: { trustState: 'claimed' } }) : [];
    this.forgetOthers(new Set(controllers.map((controller) => controller.id)));
    await this.loadChannels(controllers);
    this.roster = JSON.stringify(
      controllers.map(({ id, name }) => [id, name, this.appliedConfigurations.get(id)?.contentHash ?? null]).sort(),
    );
    const controllerByHardwareId = new Map<string, { controller: WagoControllerRow; serverId: number }>();
    for (const controller of controllers) {
      const serverId = controller.mqttServerId ?? settings?.defaultMqttServerId;
      if (serverId) controllerByHardwareId.set(controller.hardwareId, { controller, serverId });
    }
    const serverIds = new Set([...controllerByHardwareId.values()].map(({ serverId }) => serverId));
    // Set first: a new subscription may deliver a retained state at once.
    this.controllerByHardwareId = controllerByHardwareId;
    this.capabilities = new Map(controllers.map((controller) => [controller.id, controller.capabilities]));
    try {
      if (settings) await this.subscribe(serverIds, settings.operationalPrefix);
      this.subscribed = true;
    } catch (error) {
      this.subscribed = false;
      throw error;
    } finally {
      this.emit({ controllerId: null });
    }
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

  /** Replaces the subscriptions once all new ones are in place, so no message is missed in between. */
  private async subscribe(serverIds: ReadonlySet<number>, prefix: string): Promise<void> {
    const topic = operationalWildcardTopic(prefix);
    const replacements: PluginMqttSubscription[] = [];
    try {
      for (const serverId of serverIds)
        replacements.push(
          await this.context.mqtt.subscribe(serverId, topic, (message) =>
            this.onMessage(serverId, prefix, message.topic, message.payload),
          ),
        );
    } catch (error) {
      replacements.forEach((subscription) => subscription.unsubscribe());
      throw new LiveSubscriptionError(error);
    }
    this.subscriptions.splice(0).forEach((subscription) => subscription.unsubscribe());
    if (this.destroyed) replacements.forEach((subscription) => subscription.unsubscribe());
    else this.subscriptions.push(...replacements);
  }
}
