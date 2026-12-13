// The topics self-defined devices listen to. Subscriptions are shared in `MqttClientService`; here the last message of
// every topic is kept while somebody listens, because a broker sends what it keeps only to the first subscription.
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../../mqtt/mqtt-connection.event';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { matchesTopicFilter } from '../../../mqtt/topic-filter';

export interface TopicMessage {
  id: string;
  topic: string;
  /** Parsed when it is JSON, else the text. */
  payload: unknown;
  text: string;
  /** The broker kept it: nobody knows when it was sent. */
  retained: boolean;
  /** Asked for once more; not news to anybody who heard it before. */
  repeated: boolean;
  observedAt: string;
}

export type TopicListener = (message: TopicMessage) => void;
export type ConnectionListener = (connected: boolean) => void;
type Qos = 0 | 1 | 2;

type Server = {
  listeners: Set<{ filter: string; hear: TopicListener }>;
  /** The last message per topic. */
  last: Map<string, TopicMessage>;
  /** Topics whose kept message was asked for again. */
  repeating: Set<string>;
};

/** How many topics that only wildcards cover are remembered per server. */
const MAX_REMEMBERED = 1_000;

@Injectable()
export class MqttTopicsService implements OnModuleDestroy {
  private readonly servers = new Map<number, Server>();
  private readonly connections = new Map<number, Set<ConnectionListener>>();

  constructor(private readonly client: MqttClientService) {}

  onModuleDestroy(): void {
    this.servers.clear();
    this.connections.clear();
  }

  /** `qos` null: the default of the server. */
  listen(serverId: number, filter: string, qos: number | null, hear: TopicListener): () => void {
    const server = this.servers.get(serverId) ?? { listeners: new Set(), last: new Map(), repeating: new Set() };
    this.servers.set(serverId, server);
    const listener = { filter, hear };
    const isNew = ![...server.listeners].some((other) => other.filter === filter);
    server.listeners.add(listener);
    const wanted = (qos ?? undefined) as Qos | undefined;
    // Somebody else subscribed before and got what the broker keeps.
    const missedKept = isNew && this.client.isSubscribed(serverId, filter);
    // Never rejects: without a connection the subscription follows as soon as there is one.
    void this.client
      .subscribe(serverId, filter, wanted)
      .then(
        () => {
          if (missedKept) return this.client.requestRetained(serverId, filter);
        },
        () => undefined,
      )
      .catch(() => undefined);
    return () => {
      if (!server.listeners.delete(listener)) return;
      void this.client.unsubscribe(serverId, filter, wanted).catch(() => undefined);
      for (const topic of server.last.keys()) if (!isHeard(server, topic)) server.last.delete(topic);
      if (server.listeners.size === 0 && this.servers.get(serverId) === server) this.servers.delete(serverId);
    };
  }

  /** The last message of a topic since the server is connected. */
  last(serverId: number, topic: string): TopicMessage | null {
    return this.servers.get(serverId)?.last.get(topic) ?? null;
  }

  /** The messages the broker keeps, as far as no newer one came. */
  kept(serverId: number, filter: string): TopicMessage[] {
    const last = this.servers.get(serverId)?.last.values() ?? [];
    return [...last].filter(({ topic, retained }) => retained && matchesTopicFilter(filter, topic));
  }

  /** Has the broker send what it keeps for a topic once more. */
  repeat(serverId: number, topic: string): void {
    const server = this.servers.get(serverId);
    if (!server || !this.client.isConnected(serverId)) return;
    server.last.delete(topic);
    server.repeating.add(topic);
    void this.client.requestRetained(serverId, topic).catch(() => undefined);
  }

  isConnected(serverId: number): boolean {
    return this.client.isConnected(serverId);
  }

  /** Keeps the server connected and tells when the connection is made or lost. */
  onConnection(serverId: number, listener: ConnectionListener): () => void {
    const listeners = this.connections.get(serverId) ?? new Set();
    this.connections.set(serverId, listeners);
    listeners.add(listener);
    void this.client.connect(serverId).catch(() => undefined);
    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.connections.get(serverId) === listeners) this.connections.delete(serverId);
    };
  }

  @OnEvent(MqttConnectionEvent.EVENT_NAME)
  connectionChanged({ serverId, connected }: MqttConnectionEvent): void {
    // Nobody knows what was sent meanwhile; the broker sends what it keeps again.
    this.servers.get(serverId)?.last.clear();
    this.servers.get(serverId)?.repeating.clear();
    for (const listener of [...(this.connections.get(serverId) ?? [])]) listener(connected);
  }

  @OnEvent(MqttMessageEvent.EVENT_NAME)
  messageReceived({ serverId, topic, payload, payloadBuffer, retained }: MqttMessageEvent): void {
    const server = this.servers.get(serverId);
    const listeners = server ? [...server.listeners].filter(({ filter }) => matchesTopicFilter(filter, topic)) : [];
    if (!server || listeners.length === 0) return;
    const text = payloadBuffer.toString();
    const held = server.last.get(topic);
    // Overlapping subscriptions bring the same kept message more than once; an older one never replaces a newer one.
    if (retained && held) return;
    const message: TopicMessage = {
      id: randomUUID(),
      topic,
      payload,
      text,
      retained,
      repeated: retained && server.repeating.delete(topic),
      observedAt: new Date().toISOString(),
    };
    const named = listeners.some(({ filter }) => filter === topic);
    if (named || held || server.last.size < MAX_REMEMBERED) server.last.set(topic, message);
    for (const { hear } of listeners) hear(message);
  }
}

const isHeard = (server: Server, topic: string): boolean =>
  [...server.listeners].some(({ filter }) => matchesTopicFilter(filter, topic));
