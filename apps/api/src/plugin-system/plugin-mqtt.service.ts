import type { PluginMqttMessage, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { Injectable, LoggerService } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { MqttClientService } from '../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../mqtt/mqtt-connection.event';
import { MqttMessageEvent } from '../mqtt/mqtt-message.event';

const MAX_QUEUED_MESSAGES_PER_SUBSCRIPTION = 100;
/** A publish of a plugin never waits longer than this for a connection, and then again for the broker's answer. */
export const PLUGIN_PUBLISH_TIMEOUT_SECONDS = 10;

interface Subscription {
  pluginId: string;
  pluginName: string;
  serverId: number;
  topicFilter: string;
  handler: (message: PluginMqttMessage) => void | Promise<void>;
  logger: LoggerService;
  queue: PluginMqttMessage[];
  processing: boolean;
  overflowLogged: boolean;
}

export function mqttTopicMatches(topicFilter: string, topic: string): boolean {
  const filterLevels = topicFilter.split('/');
  const topicLevels = topic.split('/');

  if (topic.startsWith('$') && !topicFilter.startsWith('$') && ['#', '+'].includes(filterLevels[0])) {
    return false;
  }

  return (
    filterLevels.every((filterLevel, index) => {
      if (filterLevel === '#') {
        return index === filterLevels.length - 1;
      }
      return filterLevel === '+' || filterLevel === topicLevels[index];
    }) &&
    (filterLevels.at(-1) === '#' || filterLevels.length === topicLevels.length)
  );
}

/** Routes shared-client MQTT messages to the plugin handlers that requested them. */
@Injectable()
export class PluginMqttService {
  private readonly subscriptions = new Set<Subscription>();
  private readonly connectionListeners = new Set<{
    pluginId: string;
    serverId: number;
    listener: (connected: boolean) => void;
    logger: LoggerService;
  }>();

  constructor(
    private readonly mqtt: MqttClientService,
    events: EventEmitter2,
  ) {
    events.on(MqttMessageEvent.EVENT_NAME, (event: MqttMessageEvent) => this.deliver(event));
    events.on(MqttConnectionEvent.EVENT_NAME, (event: MqttConnectionEvent) => this.announce(event));
  }

  onConnection(
    pluginId: string,
    logger: LoggerService,
    serverId: number,
    listener: (connected: boolean) => void,
  ): () => void {
    const entry = { pluginId, serverId, listener, logger };
    this.connectionListeners.add(entry);
    return () => void this.connectionListeners.delete(entry);
  }

  private announce({ serverId, connected }: MqttConnectionEvent): void {
    for (const entry of this.connectionListeners) {
      if (entry.serverId !== serverId) continue;
      try {
        entry.listener(connected);
      } catch (error) {
        entry.logger.error(`MQTT connection listener of server ${serverId} failed`, (error as Error).stack);
      }
    }
  }

  async subscribe(
    pluginId: string,
    pluginName: string,
    logger: LoggerService,
    serverId: number,
    topicFilter: string,
    handler: Subscription['handler'],
  ): Promise<PluginMqttSubscription> {
    const subscription = {
      pluginId,
      pluginName,
      logger,
      serverId,
      topicFilter,
      handler,
      queue: [],
      processing: false,
      overflowLogged: false,
    };
    this.subscriptions.add(subscription);
    // Somebody else subscribed this filter before and got what the broker keeps: ask for it once more.
    const missedKept = this.mqtt.isSubscribed(serverId, topicFilter);
    try {
      await this.mqtt.subscribe(serverId, topicFilter, undefined, true);
      if (missedKept) await this.mqtt.requestRetained(serverId, topicFilter);
    } catch (error) {
      if (this.subscriptions.delete(subscription)) {
        await this.mqtt.unsubscribe(serverId, topicFilter).catch((unsubscribeError) => {
          logger.error(`Failed to unsubscribe from MQTT topic "${topicFilter}"`, (unsubscribeError as Error).stack);
        });
      }
      throw error;
    }

    return { unsubscribe: () => this.unsubscribe(subscription) };
  }

  async publish(
    serverId: number,
    topic: string,
    payload: string | Buffer,
    options?: { qos?: 0 | 1 | 2; retain?: boolean },
  ): Promise<void> {
    await this.mqtt.publish(serverId, topic, payload, options, {
      connectionTimeoutSeconds: PLUGIN_PUBLISH_TIMEOUT_SECONDS,
      acknowledgementTimeoutSeconds: PLUGIN_PUBLISH_TIMEOUT_SECONDS,
    });
  }

  async refreshConnection(serverId: number): Promise<void> {
    await this.mqtt.refreshConnection(serverId);
  }

  clearPlugin(pluginId: string): void {
    for (const entry of this.connectionListeners) {
      if (entry.pluginId === pluginId) this.connectionListeners.delete(entry);
    }
    for (const subscription of this.subscriptions) {
      if (subscription.pluginId === pluginId) {
        this.unsubscribe(subscription);
      }
    }
  }

  private unsubscribe(subscription: Subscription): void {
    if (!this.subscriptions.delete(subscription)) {
      return;
    }
    subscription.queue.length = 0;
    // MqttClientService reference-counts topic filters across plugins.
    void this.mqtt.unsubscribe(subscription.serverId, subscription.topicFilter).catch((error) => {
      subscription.logger.error(
        `Failed to unsubscribe from MQTT topic "${subscription.topicFilter}"`,
        (error as Error).stack,
      );
    });
  }

  private deliver(event: MqttMessageEvent): void {
    for (const subscription of this.subscriptions) {
      if (subscription.serverId !== event.serverId || !mqttTopicMatches(subscription.topicFilter, event.topic)) {
        continue;
      }
      this.enqueue(subscription, {
        serverId: event.serverId,
        topic: event.topic,
        payload: event.payloadBuffer,
        retained: event.retained,
      });
    }
  }

  private enqueue(subscription: Subscription, message: PluginMqttMessage): void {
    if (subscription.queue.length >= MAX_QUEUED_MESSAGES_PER_SUBSCRIPTION) {
      if (!subscription.overflowLogged) {
        subscription.overflowLogged = true;
        subscription.logger.warn(`MQTT handler queue for "${subscription.topicFilter}" is full; dropping new messages`);
      }
      return;
    }

    subscription.queue.push({ ...message, payload: Buffer.from(message.payload) });
    subscription.overflowLogged = false;
    if (!subscription.processing) {
      void this.processQueue(subscription);
    }
  }

  /**
   * A handler that returns nothing runs right away, so a burst of messages (hundreds of kept ones) is not dropped by the
   * queue limit, which is for handlers that take time.
   */
  private async processQueue(subscription: Subscription): Promise<void> {
    subscription.processing = true;
    try {
      while (subscription.queue.length > 0) {
        const message = subscription.queue.shift();
        if (!message) {
          continue;
        }
        try {
          const result = subscription.handler(message);
          if (result) await result;
        } catch (error) {
          subscription.logger.error(`MQTT handler for "${subscription.topicFilter}" failed`, (error as Error).stack);
        }
      }
    } finally {
      subscription.processing = false;
    }
  }
}
