import type { MqttServerRecord } from '@attraccess/application-models';

import { Inject, Injectable, Logger, OnModuleDestroy, Optional } from '@nestjs/common';
import { MQTT_SERVER_STORE, type MqttServerStore } from './mqtt-server-store.port';

import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';

import * as mqtt from 'mqtt';

import { MqttClient } from 'mqtt';

import { EncryptionService } from '../encryption/encryption.service';

import { ExternalCallTimer } from '../metrics/instrumentation/external/external.helper';

import { MetricsService } from '../metrics/metrics.service';

import { MqttClientIds } from './mqtt-client-ids';

import { buildMqttConnectionSettings } from './mqtt-connection-options';

import { connectWithin } from './connect-within';
import { MqttConnectionEvent } from './mqtt-connection.event';
import type { MqttConnectionState } from './mqtt-connection-state';
import { MqttConnectionStateTracker } from './mqtt-connection-state-tracker';

import { MqttMessageEvent } from './mqtt-message.event';

import { payloadOf } from './mqtt-payload';

import { MqttServerChangedEvent } from './mqtt-server-changed.event';

import { BrokerSubscriptions } from './broker-subscriptions';

import { backOffWhileRefused } from './refusal-back-off';

import { ServerReloads, type LoadedServer } from './server-reloads';

import { isServed, type SubscriptionQos, type TopicSubscription } from './subscription-plan';

@Injectable()
export class MqttClientService implements OnModuleDestroy {
  constructor(
    @Inject(MQTT_SERVER_STORE)
    protected readonly mqttServers: MqttServerStore,
    protected readonly eventEmitter: EventEmitter2,
    protected readonly encryptionService: EncryptionService,
    protected readonly metricsService: MetricsService,
    protected readonly externalCallTimer: ExternalCallTimer,
    @Optional() protected readonly clientIds: MqttClientIds = new MqttClientIds(),
  ) {}

  protected clients: Map<number, MqttClient> = new Map();

  protected connectionPromises: Map<number, Promise<MqttClient>> = new Map();

  /** Servers somebody needs for longer: a first attempt that takes too long goes on. */
  protected readonly lastingConnections = new Set<number>();

  protected readonly connectionVersions = new Map<number, number>();

  protected readonly connectionCancellations = new Map<number, Set<() => void>>();

  /** The servers whose connection was announced as made. */
  protected readonly announcedConnections = new Set<number>();

  /** What each server's connection attempt last did (ATT-530). */
  protected readonly connectionStates = new MqttConnectionStateTracker();

  /** Servers whose change this service announces itself right now. */
  protected readonly announcingChange = new Set<number>();

  protected destroyed = false;

  protected subscriptions: Map<number, Map<string, TopicSubscription>> = new Map();

  protected readonly brokerSubscriptions = new BrokerSubscriptions({
    wanted: (serverId) => this.subscriptions.get(serverId) ?? new Map(),
    defaultQos: async (serverId) =>
      ((await this.mqttServers.findServer(serverId))?.defaultSubscribeQos ?? 0) as SubscriptionQos,
    timed: (request) => this.externalCallTimer.time('mqtt', 'subscribe', request),
    warn: (message) => this.logger.warn(message),
  });

  protected readonly logger = new Logger(MqttClientService.name);

  /** Edited servers whose new settings are being loaded. */
  protected readonly serverReloads = new ServerReloads({
    isUsed: (serverId) =>
      !this.destroyed &&
      (this.clients.has(serverId) || this.connectionPromises.has(serverId) || this.subscriptions.has(serverId)),
    load: (serverId) => this.loadServer(serverId),
    apply: async (serverId, loaded) => {
      this.dropConnection(serverId);
      if (loaded) await this.getOrCreateClient(serverId, true, loaded);
    },
    warn: (message) => this.logger.warn(message),
  });

  async onModuleDestroy() {
    this.destroyed = true;
    this.serverReloads.cancelAll();
    const tracked = new Set(this.connectionCancellations.keys());
    this.connectionCancellations.forEach((cancellations) => cancellations.forEach((cancel) => cancel()));
    this.connectionCancellations.clear();
    // Disconnect all clients on shutdown
    this.logger.log(`Disconnecting from ${this.clients.size} MQTT servers`);
    for (const [id, client] of this.clients.entries()) {
      if (!tracked.has(id)) client.end(true);
      this.clients.delete(id);
    }
  }

  /** End connected and reconnecting clients, including failed startup attempts,
   * before loading the current endpoint/credentials. Topic reference counts are
   * retained and replayed on the new connection. Late old-client events are inert.
   */
  async refreshConnection(serverId: number): Promise<void> {
    // Other connections to this server (the message explorer's) reconnect too.
    this.announcingChange.add(serverId);
    try {
      this.eventEmitter.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(serverId));
    } finally {
      this.announcingChange.delete(serverId);
    }
    await this.serverReloads.duringRefresh(serverId, async () => {
      this.dropConnection(serverId);
      await this.getOrCreateClient(serverId, true);
    });
  }

  /** An edited server: what uses the shared connection goes on with the new settings. A deleted one: it ends. */
  @OnEvent(MqttServerChangedEvent.EVENT_NAME)
  async onServerChanged({ serverId }: MqttServerChangedEvent): Promise<void> {
    if (this.announcingChange.has(serverId)) return;
    await this.serverReloads.start(serverId);
  }

  /**
   * The shared connections this instance must keep up, whether each is up: those something listens on (a wanted
   * subscription). A held connection that is down keeps trying to reconnect, also after a refused login. One used only
   * for a publish, a discovery scan or a finished trial is not held, nor one dropped on purpose (ATT-1164 alerts on held
   * ones only).
   */
  heldConnections(): Array<{ serverId: number; connected: boolean }> {
    return [...this.clients.entries()]
      .filter(([serverId]) => this.isHeld(serverId))
      .map(([serverId, client]) => ({ serverId, connected: client.connected === true }));
  }

  /** A shared connection something listens on. */
  private isHeld(serverId: number): boolean {
    return this.clients.has(serverId) && (this.subscriptions.get(serverId)?.size ?? 0) > 0;
  }

  /**
   * The state of this instance's shared connection to a server. Only a held connection, or one being opened now,
   * is in use: nothing connects just to show a state.
   */
  connectionState(serverId: number): MqttConnectionState {
    const inUse = this.isHeld(serverId) || this.connectionPromises.has(serverId);
    return this.connectionStates.stateOf(serverId, inUse, this.clients.get(serverId)?.connected === true);
  }

  /** The states of the servers this instance has a connection or attempt for; the others are not in use. */
  connectionStatesInUse(): Record<number, MqttConnectionState> {
    const ids = new Set([...this.clients.keys(), ...this.connectionPromises.keys()]);
    const states: Record<number, MqttConnectionState> = {};
    for (const id of ids) {
      const state = this.connectionState(id);
      if (state.state !== 'not_in_use') states[id] = state;
    }
    return states;
  }

  isConnected(serverId: number): boolean {
    return this.clients.get(serverId)?.connected === true;
  }

  /** Opens the shared connection; `keepTrying` also when the first attempt, which decides the answer, takes too long. */
  async connect(serverId: number, keepTrying = true): Promise<void> {
    await this.getOrCreateClient(serverId, keepTrying);
  }

  /** Whether anybody subscribed to exactly this topic filter. */
  isSubscribed(serverId: number, topic: string): boolean {
    return this.subscriptions.get(serverId)?.has(topic) === true;
  }

  /** Subscribes to a topic once more, so the broker sends the message it keeps for it again. */
  async requestRetained(serverId: number, topic: string): Promise<void> {
    const subscription = this.subscriptions.get(serverId)?.get(topic);
    const client = this.clients.get(serverId);
    if (!subscription || !client?.connected) return;
    Object.assign(subscription, { wantsKept: true, refused: undefined });
    await this.syncSubscription(serverId, client, topic, subscription);
  }

  protected dropConnection(serverId: number): void {
    this.connectionVersions.set(serverId, (this.connectionVersions.get(serverId) ?? 0) + 1);
    if (!this.connectionCancellations.has(serverId)) this.clients.get(serverId)?.end(true);
    this.connectionCancellations.get(serverId)?.forEach((cancel) => cancel());
    this.connectionCancellations.delete(serverId);
    this.clients.delete(serverId);
    this.updateHealthyServerCount();
    this.connectionPromises.delete(serverId);
    this.lastingConnections.delete(serverId);
    this.connectionStates.forget(serverId);
    this.brokerSubscriptions.disconnected(serverId);
    this.announceConnection(serverId, false);
  }

  protected announceConnection(serverId: number, connected: boolean): void {
    if (this.announcedConnections.has(serverId) === connected) return;
    if (connected) this.announcedConnections.add(serverId);
    else this.announcedConnections.delete(serverId);
    this.eventEmitter.emit(MqttConnectionEvent.EVENT_NAME, new MqttConnectionEvent(serverId, connected));
  }

  /** `loaded`: what a new connection is made of, when it is there already. */
  protected async getOrCreateClient(
    serverId: number,
    keepTryingToConnect = false,
    loaded?: LoadedServer,
  ): Promise<MqttClient> {
    if (this.destroyed) throw new Error('MQTT connections have stopped');
    // Counts for a connection somebody else is opening too.
    if (keepTryingToConnect) this.lastingConnections.add(serverId);
    // If there's an existing connection being established, wait for it
    if (this.connectionPromises.has(serverId)) {
      const connectionPromise = this.connectionPromises.get(serverId);
      if (connectionPromise) {
        return connectionPromise;
      }
    }

    const existing = this.clients.get(serverId);
    // `connected` is true a little before the connection is set up and its subscriptions are asked for again.
    if (existing?.connected && this.announcedConnections.has(serverId)) return existing;

    // Otherwise, create a new connection promise
    const version = this.connectionVersions.get(serverId) ?? 0;
    // An offline client still owns its identity and automatic reconnect loop.
    // Creating another client here makes the broker kick them off in turn.
    const connectionPromise = existing
      ? this.waitForReconnect(serverId, existing)
      : this.createClient(serverId, loaded);
    this.connectionPromises.set(serverId, connectionPromise);

    try {
      const client = await connectionPromise;
      if (version !== (this.connectionVersions.get(serverId) ?? 0)) throw new Error('MQTT connection was replaced');
      this.clients.set(serverId, client);
      return client;
    } finally {
      if (this.connectionPromises.get(serverId) === connectionPromise) {
        this.connectionPromises.delete(serverId);
        this.lastingConnections.delete(serverId);
      }
    }
  }

  protected waitForReconnect(serverId: number, client: MqttClient): Promise<MqttClient> {
    return new Promise((resolve, reject) => {
      const cancellations = this.connectionCancellations.get(serverId) ?? new Set<() => void>();
      this.connectionCancellations.set(serverId, cancellations);
      const finish = (error?: Error) => {
        clearTimeout(timeout);
        client.removeListener('connect', onConnect);
        client.removeListener('end', cancel);
        cancellations.delete(cancel);
        if (error) reject(error);
        else resolve(client);
      };
      const onConnect = () => finish();
      const cancel = () => finish(new Error('MQTT connection was replaced'));
      const timeout = setTimeout(() => finish(new Error(`Timeout reconnecting to MQTT server ${serverId}`)), 10000);
      cancellations.add(cancel);
      client.once('connect', onConnect);
      client.once('end', cancel);
    });
  }

  /**
   * Counts who wants a topic filter. The broker only gets the ones no other covers, so a message comes once.
   * `kept: false`: nobody needs the messages the broker keeps, only what comes from now on.
   */
  async subscribe(
    serverId: number,
    topic: string,
    qos?: SubscriptionQos,
    requireAcknowledgement = false,
    { kept = true }: { kept?: boolean } = {},
  ): Promise<void> {
    const subscription = this.want(serverId, topic, qos, kept);
    try {
      const client = await this.getOrCreateClient(serverId, true);
      await this.syncSubscription(serverId, client, topic, subscription);
    } catch (error) {
      if (requireAcknowledgement) {
        throw error;
      }
      // The client will keep trying to connect and will subscribe on next connect.
      this.logger.warn(
        `Will subscribe to topic ${topic} for server ${serverId} once connection is available: ${error?.message ?? error}`,
      );
    }
  }

  /** Tracks desired subscriptions so they can be (re)applied on connect/reconnect. */
  protected want(
    serverId: number,
    topic: string,
    qos: SubscriptionQos | undefined,
    wantsKept: boolean,
  ): TopicSubscription {
    const topics = this.subscriptions.get(serverId) ?? new Map<string, TopicSubscription>();
    this.subscriptions.set(serverId, topics);
    const existing = topics.get(topic);
    if (existing) {
      existing.qosCounts.set(qos, (existing.qosCounts.get(qos) ?? 0) + 1);
      existing.refused = undefined;
      return existing;
    }
    const subscription: TopicSubscription = { qosCounts: new Map([[qos, 1]]), wantsKept };
    this.brokerSubscriptions.joined(serverId, topic, subscription);
    topics.set(topic, subscription);
    return subscription;
  }

  /** Throws when the broker does not send what passes the filter although it is still wanted. */
  protected async syncSubscription(
    serverId: number,
    client: MqttClient,
    topic: string,
    subscription: TopicSubscription,
  ): Promise<void> {
    const failures = await this.brokerSubscriptions.sync(serverId, client);
    const wanted = this.subscriptions.get(serverId);
    if (wanted?.get(topic) !== subscription) return;
    const unserved = isServed(wanted, topic) ? null : (subscription.refused ?? new Error('Connection closed'));
    const failure = failures.get(topic) ?? unserved;
    if (failure) throw failure;
  }

  async unsubscribe(serverId: number, topic: string, qos?: SubscriptionQos): Promise<void> {
    const topics = this.subscriptions.get(serverId);
    const subscription = topics?.get(topic);
    const qosCount = subscription?.qosCounts.get(qos);
    if (!topics || !subscription || !qosCount) {
      return;
    }
    const client = this.clients.get(serverId);
    if (qosCount === 1) {
      subscription.qosCounts.delete(qos);
    } else {
      subscription.qosCounts.set(qos, qosCount - 1);
    }

    if (subscription.qosCounts.size === 0) {
      topics.delete(topic);
      if (client) this.brokerSubscriptions.leave(serverId, client, topic, subscription);
      if (topics.size === 0) {
        this.subscriptions.delete(serverId);
      }
    }

    // A pending subscribe operation will see the updated desired state.
    if (!client?.connected) {
      return;
    }

    const failure = (await this.brokerSubscriptions.sync(serverId, client)).get(topic);
    if (failure) throw failure;
  }

  async publish(
    serverId: number,
    topic: string,
    message: string | Buffer,
    options?: { qos?: 0 | 1 | 2; retain?: boolean },
    completion?: {
      awaitAcknowledgement?: boolean;
      acknowledgementTimeoutSeconds?: number;
      connectionTimeoutSeconds?: number;
    },
  ): Promise<void> {
    try {
      const [client, server] = await Promise.all([
        connectWithin(this.getOrCreateClient(serverId), serverId, completion?.connectionTimeoutSeconds),
        this.mqttServers.findServer(serverId),
      ]);

      if (!server) {
        throw new Error(`MQTT server with ID ${serverId} not found`);
      }

      const qos: 0 | 1 | 2 = (options?.qos ?? (server.defaultPublishQos as 0 | 1 | 2) ?? 0) as 0 | 1 | 2;
      const retain: boolean = options?.retain ?? Boolean(server.defaultPublishRetain ?? false);
      const startPublish = () =>
        new Promise<void>((resolve, reject) => {
          client.publish(topic, message, { qos, retain }, (error) => {
            if (error) {
              this.logger.error(`Failed to publish to topic ${topic}: ${error.message}`);
              reject(error);
            } else {
              // Never the payload: it can hold credentials, such as those a controller is given.
              this.logger.debug(`Published ${Buffer.byteLength(message)} bytes to topic ${topic}`);
              resolve();
            }
          });
        });

      if (completion?.awaitAcknowledgement === false) {
        // The flow continues after dispatch, while the background operation still records metrics.
        void this.externalCallTimer.time('mqtt', 'publish', startPublish).catch(() => undefined);
        return;
      }

      const completionTimeout = completion?.acknowledgementTimeoutSeconds;
      return this.externalCallTimer.time('mqtt', 'publish', () => {
        const publish = startPublish();
        if (!completionTimeout) {
          return publish;
        }

        let acknowledgementTimeout: ReturnType<typeof setTimeout> | undefined;
        return Promise.race([
          publish,
          new Promise<never>((_resolve, reject) => {
            acknowledgementTimeout = setTimeout(() => {
              const error = new Error(`MQTT publish acknowledgement timed out after ${completionTimeout} seconds`);
              error.name = 'MqttAcknowledgementTimeoutError';
              reject(error);
            }, completionTimeout * 1000);
          }),
        ]).finally(() => {
          if (acknowledgementTimeout) {
            clearTimeout(acknowledgementTimeout);
          }
        });
      });
    } catch (error) {
      this.logger.error(`Failed to publish to MQTT server ${serverId}`, error);
      throw error;
    }
  }

  /** Everything from the database a connection needs; null for a server that does not exist. */
  private async loadServer(serverId: number): Promise<LoadedServer | null> {
    const server = await this.mqttServers.findServer(serverId);
    return server ? { server, password: await this.resolveServerPassword(server) } : null;
  }

  protected async createClient(serverId: number, given?: LoadedServer): Promise<MqttClient> {
    const version = this.connectionVersions.get(serverId) ?? 0;
    // Given settings connect right away: nothing that can fail lies between dropping and connecting.
    const loaded = given ?? (await this.loadServer(serverId));

    if (!loaded) {
      throw new Error(`MQTT server with ID ${serverId} not found`);
    }
    const { server, password } = loaded;
    if (this.destroyed || version !== (this.connectionVersions.get(serverId) ?? 0))
      throw new Error('MQTT connection was replaced');

    return new Promise((resolve, reject) => {
      const { url, options, tlsVerificationDisabled } = buildMqttConnectionSettings(server, password, {
        clientId: this.clientIds.forServer(server),
        clean: true,
        reconnectPeriod: 5000,
        // A broker that refuses one login, for example while it starts, must not end the connection for good.
        reconnectOnConnackError: true,
        // The client library would not tell when the broker refuses a topic after a reconnect.
        resubscribe: false,
      });
      if (tlsVerificationDisabled) {
        this.logger.warn(
          `TLS certificate verification is disabled for MQTT server ${server.name} (${url}) - connection is not protected against man-in-the-middle attacks`,
        );
      }

      const client = mqtt.connect(url, options);
      backOffWhileRefused(client);
      this.connectionStates.connecting(serverId);
      // Track ownership before the first CONNACK, including attempts allowed to
      // reconnect after their initial wait has timed out.
      this.clients.set(serverId, client);
      let active = true;
      const cancellations = this.connectionCancellations.get(serverId) ?? new Set<() => void>();
      this.connectionCancellations.set(serverId, cancellations);
      const cancel = () => {
        if (!active) return;
        active = false;
        clearTimeout(timeout);
        cancellations.delete(cancel);
        if (this.clients.get(serverId) === client) {
          this.clients.delete(serverId);
          this.connectionStates.forget(serverId);
        }
        client.end(true);
        reject(new Error('MQTT connection was replaced'));
      };
      cancellations.add(cancel);

      client.on('message', (topic, payloadBuffer, packet) => {
        if (!active) return;
        const payloadString = payloadBuffer.toString();
        this.logger.debug(`mqtt message: ${topic}: ${payloadString}`);

        this.eventEmitter.emit(
          MqttMessageEvent.EVENT_NAME,
          new MqttMessageEvent(serverId, topic, payloadOf(payloadString), payloadBuffer, packet?.retain === true),
        );
      });

      client.on('connect', () => {
        if (!active) return;
        this.logger.log(`Connected to MQTT server ${server.name} (${url})`);
        this.clients.set(serverId, client);
        this.connectionStates.connected(serverId);
        this.updateHealthyServerCount();
        this.announceConnection(serverId, true);
        void this.resubscribe(server, client);
        resolve(client);
      });

      client.on('error', (error) => {
        if (!active) return;
        this.logger.error(`MQTT connection error for server ${server.name} (${url}): ${error.message}`);
        this.connectionStates.error(serverId, error.message || String(error), client.connected);
        this.updateHealthyServerCount();
      });

      client.on('reconnect', () => {
        if (!active) return;
        this.logger.log(`Reconnecting to MQTT server ${server.name}`);
      });

      client.on('disconnect', () => {
        if (!active) return;
        this.logger.log(`Disconnected from MQTT server ${server.name}`);
      });

      client.on('offline', () => {
        if (!active) return;
        this.logger.log(`MQTT client for server ${server.name} is offline`);
        this.updateHealthyServerCount();
      });

      client.on('close', () => {
        if (!active) return;
        // A broken connection reconnects; the tracker keeps an error that came with it.
        this.connectionStates.closed(serverId);
        this.brokerSubscriptions.disconnected(serverId);
        this.announceConnection(serverId, false);
      });

      // Reject after 10 seconds if connection hasn't been established
      const timeout = setTimeout(() => {
        if (!client.connected) {
          const errorMsg = `Timeout connecting to MQTT server ${server.name}`;
          this.connectionStates.timedOut(serverId, errorMsg);
          reject(new Error(errorMsg));
          if (!this.lastingConnections.has(serverId)) {
            cancel();
          }
        }
      }, 10000);

      // Clear timeout when connected
      client.once('connect', () => {
        clearTimeout(timeout);
      });
    });
  }

  /** The wanted topics on a connection that was just made. */
  protected async resubscribe(server: MqttServerRecord, client: MqttClient): Promise<void> {
    const defaultQos = server.defaultSubscribeQos as SubscriptionQos;
    for (const [topic, error] of await this.brokerSubscriptions.connected(server.id, client, defaultQos)) {
      this.logger.warn(`Failed to (re)subscribe to ${topic} on server ${server.name}: ${error.message}`);
    }
  }

  protected updateHealthyServerCount(): void {
    const healthyCount = Array.from(this.clients.values()).filter((c) => c.connected).length;
    this.metricsService.mqttServersHealthy.set(healthyCount);
  }

  async resolveServerPassword(server: MqttServerRecord): Promise<string | null> {
    if (!server.password) {
      return null;
    }

    if (this.encryptionService.isEncrypted(server.password)) {
      return this.encryptionService.decrypt(server.password);
    }

    const plaintext = server.password;
    const encrypted = this.encryptionService.encrypt(plaintext);
    await this.mqttServers.storeEncryptedPassword(server.id, encrypted);
    return plaintext;
  }
}
