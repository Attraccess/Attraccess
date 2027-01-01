/** The MQTT subscriptions: rebuilt as one set whenever a server, controller or enrollment changes. */
import { ConflictException } from '@nestjs/common';
import type { PluginContext, PluginMqttMessage, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import {
  acknowledgementHardwareId,
  acknowledgementWildcardTopic,
  configurationReportedHardwareId,
  configurationReportedWildcardTopic,
  DISCOVERY_ROOT,
  discoveryTopic,
  heartbeatTopic,
} from '../protocol/index';
import { LAST_WILL_TOPIC } from '../../shared/capabilities';
import type { WagoCore } from './core';
import type { WagoEnrollment } from './enrollment.entity';
import { ENROLLMENT_RETRY_MS, MqttSubscriptionError } from './model';
import type { WagoSettingsStore } from './settings';

export async function subscribeMqtt(
  context: PluginContext,
  ...args: Parameters<PluginContext['mqtt']['subscribe']>
): Promise<PluginMqttSubscription> {
  try {
    return await context.mqtt.subscribe(...args);
  } catch (error) {
    throw new MqttSubscriptionError(error);
  }
}

/** Where the messages of the subscriptions go. */
export interface WagoMessageHandlers {
  activeEnrollments(): Promise<WagoEnrollment[]>;
  discovery(serverId: number, topic: string, payload: Buffer): Promise<void>;
  heartbeat(hardwareId: string, payload: Buffer): Promise<void>;
  configurationReport(controllerId: number, payload: Buffer): void;
  commandAcknowledgement(controllerId: number, payload: Buffer): void;
}

export class WagoSubscriptions {
  private readonly subscriptions: PluginMqttSubscription[] = [];
  private readonly networkSubscriptions = new Map<number, PluginMqttSubscription[]>();
  private networkSubscriptionRevision = 0;
  private activeSubscriptionGeneration = 0;
  private subscriptionRebuild = Promise.resolve();
  private subscriptionRetryTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly core: WagoCore,
    private readonly settings: WagoSettingsStore,
    private readonly handlers: WagoMessageHandlers,
  ) {}

  destroy(): void {
    this.networkSubscriptions.forEach((subscriptions) =>
      subscriptions.forEach((subscription) => subscription.unsubscribe()),
    );
    this.networkSubscriptions.clear();
    this.unsubscribe();
    if (this.subscriptionRetryTimer) clearTimeout(this.subscriptionRetryTimer);
  }

  scheduleRetry(): void {
    if (this.core.destroyed || this.subscriptionRetryTimer) return;
    this.subscriptionRetryTimer = setTimeout(() => {
      this.subscriptionRetryTimer = null;
      if (this.core.destroyed) return;
      void this.refresh().catch((error) => {
        this.core.context.logger.warn(`Could not refresh WAGO MQTT subscriptions: ${String(error)}`);
        this.scheduleRetry();
      });
    }, ENROLLMENT_RETRY_MS);
  }

  async refresh(): Promise<void> {
    if (this.core.destroyed) return;
    const rebuild = this.subscriptionRebuild.then(() => this.rebuild());
    this.subscriptionRebuild = rebuild.catch(() => undefined);
    return rebuild;
  }

  /** Never fails: a refresh that did not work is retried in the background. */
  async refreshAfter(change: string): Promise<void> {
    await this.refresh().catch((error) => {
      this.core.context.logger.warn(`Could not refresh WAGO MQTT subscriptions after ${change}: ${String(error)}`);
      this.scheduleRetry();
    });
  }

  /** Establish the migrated controller's subscriptions without rebuilding or
   * contacting any previous broker. Retained state is replayed only after the
   * complete new set is installed; old captured broker maps become inert.
   */
  async refreshController(controllerId: number): Promise<void> {
    const controller = await this.core.claimedController(controllerId),
      settings = await this.settings.get();
    const serverId = controller.mqttServerId;
    if (!serverId) throw new ConflictException('Controller MQTT server is unavailable');
    const subscriptions: PluginMqttSubscription[] = [];
    let retained: Buffer | undefined;
    const active = () => !this.core.destroyed && this.networkSubscriptions.get(controllerId) === subscriptions;
    try {
      const root = `${settings.operationalPrefix}/v1/controllers/${controller.hardwareId}`;
      for (const suffix of [
        'state',
        'measurements',
        'faults',
        'configuration/reported',
        'acknowledgements',
        'heartbeat',
        LAST_WILL_TOPIC,
      ]) {
        subscriptions.push(
          await subscribeMqtt(this.core.context, serverId, `${root}/${suffix}`, async (message) => {
            if (message.serverId !== controller.mqttServerId || message.topic !== `${root}/${suffix}`) return;
            if (!active()) {
              if (!this.core.destroyed && suffix === 'state' && message.payload.length <= 65_536)
                retained = Buffer.from(message.payload);
              return;
            }
            if (suffix === 'heartbeat') await this.handlers.heartbeat(controller.hardwareId, message.payload);
            else {
              this.core.values.ingest(controllerId, suffix, message.payload);
              if (suffix === 'configuration/reported') this.handlers.configurationReport(controllerId, message.payload);
              if (suffix === 'acknowledgements') this.handlers.commandAcknowledgement(controllerId, message.payload);
            }
          }),
        );
      }
      if (this.core.destroyed) throw new Error('Controller subscriptions stopped');
      this.networkSubscriptions.get(controllerId)?.forEach((subscription) => subscription.unsubscribe());
      this.networkSubscriptions.set(controllerId, subscriptions);
      this.networkSubscriptionRevision++;
      this.core.controllersChanged();
      if (retained) this.core.values.ingest(controllerId, 'state', retained);
    } catch (error) {
      subscriptions.forEach((subscription) => subscription.unsubscribe());
      throw error;
    }
  }

  private async rebuild(): Promise<void> {
    if (this.core.destroyed) return;
    const networkRevision = this.networkSubscriptionRevision;
    const settings = await this.settings.get();
    const [controllers, enrollments] = await Promise.all([
      this.core.tables.controllers.find(),
      this.handlers.activeEnrollments(),
    ]);
    const serverIds = new Set<number>();
    if (settings.defaultMqttServerId) serverIds.add(settings.defaultMqttServerId);
    controllers
      .filter((controller) => controller.trustState === 'claimed')
      .forEach((controller) => {
        const serverId = controller.mqttServerId ?? settings.defaultMqttServerId;
        if (serverId) serverIds.add(serverId);
      });
    enrollments.forEach((enrollment) => {
      serverIds.add(enrollment.mqttServerId);
    });
    const generation = this.activeSubscriptionGeneration + 1;
    const replacements: PluginMqttSubscription[] = [];
    const retainedStates = new Map<number, Buffer>();
    const earlyAnnouncements = new Map<string, PluginMqttMessage>();
    try {
      for (const serverId of serverIds) {
        await this.subscribeDiscovery(serverId, enrollments, generation, replacements, earlyAnnouncements);
        if (this.core.destroyed) {
          replacements.forEach((subscription) => subscription.unsubscribe());
          return;
        }
        const claimedControllers = controllers.filter(
          (item) => item.trustState === 'claimed' && (item.mqttServerId ?? settings.defaultMqttServerId) === serverId,
        );
        const controllersByHardwareId = new Map(
          claimedControllers.map((controller) => [controller.hardwareId, controller]),
        );
        replacements.push(
          await subscribeMqtt(
            this.core.context,
            serverId,
            configurationReportedWildcardTopic(settings.operationalPrefix),
            (message) => {
              if (!this.isActiveSubscriptionGeneration(generation)) return;
              const hardwareId = configurationReportedHardwareId(settings.operationalPrefix, message.topic);
              const controller = hardwareId ? controllersByHardwareId.get(hardwareId) : undefined;
              if (controller && !this.networkSubscriptions.has(controller.id)) {
                this.handlers.configurationReport(controller.id, message.payload);
              }
            },
          ),
        );
        replacements.push(
          await subscribeMqtt(
            this.core.context,
            serverId,
            acknowledgementWildcardTopic(settings.operationalPrefix),
            (message) => {
              if (!this.isActiveSubscriptionGeneration(generation)) return;
              const hardwareId = acknowledgementHardwareId(settings.operationalPrefix, message.topic);
              const controller = hardwareId ? controllersByHardwareId.get(hardwareId) : undefined;
              if (controller && !this.networkSubscriptions.has(controller.id)) {
                this.handlers.commandAcknowledgement(controller.id, message.payload);
              }
            },
          ),
        );
        if (this.core.destroyed) {
          replacements.forEach((subscription) => subscription.unsubscribe());
          return;
        }
        for (const controller of claimedControllers) {
          for (const suffix of ['state', 'measurements', 'faults', LAST_WILL_TOPIC]) {
            replacements.push(
              await subscribeMqtt(
                this.core.context,
                serverId,
                `${settings.operationalPrefix}/v1/controllers/${controller.hardwareId}/${suffix}`,
                (message) => {
                  if (this.isActiveSubscriptionGeneration(generation) && !this.networkSubscriptions.has(controller.id))
                    this.core.values.ingest(controller.id, suffix, message.payload);
                  // MQTT may deliver a retained snapshot before the generation swap completes.
                  else if (!this.core.destroyed && suffix === 'state' && message.payload.length <= 65_536)
                    retainedStates.set(controller.id, Buffer.from(message.payload));
                },
              ),
            );
          }
          replacements.push(
            await subscribeMqtt(
              this.core.context,
              serverId,
              heartbeatTopic(settings.operationalPrefix, controller.hardwareId),
              async (message) => {
                if (!this.isActiveSubscriptionGeneration(generation) || this.networkSubscriptions.has(controller.id))
                  return;
                await this.handlers.heartbeat(controller.hardwareId, message.payload);
              },
            ),
          );
          if (this.core.destroyed) {
            replacements.forEach((subscription) => subscription.unsubscribe());
            return;
          }
        }
      }
    } catch (error) {
      replacements.forEach((subscription) => subscription.unsubscribe());
      if (error instanceof MqttSubscriptionError) {
        // One disconnected broker must not prevent an already enrolled device
        // on another broker from reconnecting after an API restart. Establish
        // controller subscriptions independently while the full generation is
        // retried; an existing independent set stays active until a full swap.
        await Promise.allSettled(
          controllers
            .filter(
              (controller) => controller.trustState === 'claimed' && !this.networkSubscriptions.has(controller.id),
            )
            .map((controller) => this.refreshController(controller.id)),
        );
      }
      throw error;
    }
    if (this.core.destroyed) {
      replacements.forEach((subscription) => subscription.unsubscribe());
      return;
    }
    // A migration may have installed its direct subscriptions after this
    // rebuild captured the old controller/broker associations. Never let that
    // stale generation discard the successfully migrated connection.
    if (networkRevision !== this.networkSubscriptionRevision) {
      replacements.forEach((subscription) => subscription.unsubscribe());
      this.scheduleRetry();
      return;
    }
    // New handlers are inert until this synchronous generation swap disables the old set.
    this.activeSubscriptionGeneration = generation;
    this.networkSubscriptions.forEach((subscriptions) =>
      subscriptions.forEach((subscription) => subscription.unsubscribe()),
    );
    this.networkSubscriptions.clear();
    retainedStates.forEach((payload, controllerId) => this.core.values.ingest(controllerId, 'state', payload));
    this.unsubscribe();
    this.subscriptions.push(...replacements);
    this.core.controllersChanged();
    for (const { serverId, topic, payload } of earlyAnnouncements.values())
      void this.handlers
        .discovery(serverId, topic, payload)
        .catch((error) =>
          this.core.context.logger.warn(`Could not read the WAGO announcement on ${topic}: ${String(error)}`),
        );
  }

  /**
   * Listens for announcements. A controller announces itself only when it connects, so one that did so while
   * Attraccess was away is known from the message the broker kept. RabbitMQ hands that out for the exact topic only,
   * never for a wildcard: every open enrollment therefore has a subscription of its own.
   */
  private async subscribeDiscovery(
    serverId: number,
    enrollments: WagoEnrollment[],
    generation: number,
    replacements: PluginMqttSubscription[],
    early: Map<string, PluginMqttMessage>,
  ): Promise<void> {
    const enrolledTopics = new Set(
      enrollments.filter((one) => one.mqttServerId === serverId).map((one) => discoveryTopic(one.hardwareId)),
    );
    replacements.push(
      await subscribeMqtt(this.core.context, serverId, `${DISCOVERY_ROOT}/+`, async ({ topic, payload }) => {
        if (!this.isActiveSubscriptionGeneration(generation) || enrolledTopics.has(topic)) return;
        await this.handlers.discovery(serverId, topic, payload);
      }),
    );
    for (const enrolledTopic of enrolledTopics) {
      if (this.core.destroyed) return;
      replacements.push(
        await subscribeMqtt(this.core.context, serverId, enrolledTopic, async (message) => {
          if (this.isActiveSubscriptionGeneration(generation))
            await this.handlers.discovery(serverId, message.topic, message.payload);
          // The kept announcement usually arrives before this set of subscriptions takes over.
          else if (
            !this.core.destroyed &&
            generation > this.activeSubscriptionGeneration &&
            message.payload.length <= 65_536
          )
            early.set(`${serverId}/${message.topic}`, {
              ...message,
              serverId,
              payload: Buffer.from(message.payload),
            });
        }),
      );
    }
  }

  private isActiveSubscriptionGeneration(generation: number): boolean {
    return !this.core.destroyed && generation === this.activeSubscriptionGeneration;
  }

  private unsubscribe(): void {
    this.subscriptions.splice(0).forEach((subscription) => subscription.unsubscribe());
  }
}
