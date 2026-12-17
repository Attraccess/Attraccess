// The topics HTTP and MQTT devices listen to. Subscriptions are shared in `MqttClientService`; here the last message of
// every topic is kept while somebody listens, because a broker sends what it keeps only to the first subscription.
import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { randomUUID } from 'node:crypto';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../../mqtt/mqtt-connection.event';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { hasWildcards, levelsMatch, matchesTopicFilter } from '../../../mqtt/topic-filter';
import { DeviceText } from '../model/value-path';

export interface TopicMessage {
  id: string;
  topic: string;
  /** Parsed when it is JSON, else the text. */
  payload: unknown;
  text: string;
  /** The same, to look for values in. */
  content: DeviceText;
  /** The broker kept it: nobody knows when it was sent. */
  retained: boolean;
  /** Asked for once more; not news to anybody who heard it before. */
  repeated: boolean;
  observedAt: string;
}

export type TopicListener = (message: TopicMessage) => void;
export type ConnectionListener = (connected: boolean) => void;
type Qos = 0 | 1 | 2;

/** Everybody who listens to a topic filter. */
type Listeners = { filter: string; levels: readonly string[]; hearing: Set<{ hear: TopicListener }> };
type Remembered = { message: TopicMessage; levels: readonly string[] };

type Server = {
  /** By topic. */
  exact: Map<string, Listeners>;
  /** By filter; only these have to be compared with each message. */
  wildcards: Map<string, Listeners>;
  /** The last message per topic. */
  last: Map<string, Remembered>;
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
    const server = this.server(serverId);
    const group = hasWildcards(filter) ? server.wildcards : server.exact;
    const known = group.get(filter);
    const listeners = known ?? { filter, levels: filter.split('/'), hearing: new Set() };
    group.set(filter, listeners);
    const listener = { hear };
    listeners.hearing.add(listener);
    const wanted = (qos ?? undefined) as Qos | undefined;
    // Somebody else subscribed before and got what the broker keeps.
    const missedKept = !known && this.client.isSubscribed(serverId, filter);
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
      if (!listeners.hearing.delete(listener)) return;
      void this.client.unsubscribe(serverId, filter, wanted).catch(() => undefined);
      // After a shutdown nothing is remembered any more.
      if (listeners.hearing.size > 0 || this.servers.get(serverId) !== server) return;
      group.delete(filter);
      forget(server, listeners);
      if (server.exact.size + server.wildcards.size === 0) this.servers.delete(serverId);
    };
  }

  /** The last message of a topic since the server is connected. */
  last(serverId: number, topic: string): TopicMessage | null {
    return this.servers.get(serverId)?.last.get(topic)?.message ?? null;
  }

  /** The messages the broker keeps, as far as no newer one came. */
  kept(serverId: number, filter: string): TopicMessage[] {
    const last = this.servers.get(serverId)?.last;
    if (!last) return [];
    const found = hasWildcards(filter) ? [...last.values()] : [last.get(filter)];
    return found.flatMap((one) =>
      one?.message.retained && matchesTopicFilter(filter, one.message.topic) ? one.message : [],
    );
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
    if (!server) return;
    const levels = topic.split('/');
    const named = server.exact.get(topic);
    const groups = [...(named ? [named] : []), ...listeningTo(server, levels)];
    if (groups.length === 0) return;
    const held = server.last.has(topic);
    // Overlapping subscriptions bring the same kept message more than once; an older one never replaces a newer one.
    if (retained && held) return;
    const text = payloadBuffer.toString();
    const message: TopicMessage = {
      id: randomUUID(),
      topic,
      payload,
      text,
      // A payload that is the text itself was no JSON, or JSON nobody should carry along.
      content: new DeviceText(text, payload === text ? null : { value: payload }),
      retained,
      repeated: retained && server.repeating.delete(topic),
      observedAt: new Date().toISOString(),
    };
    if (named || held || server.last.size < MAX_REMEMBERED) server.last.set(topic, { message, levels });
    for (const { hear } of groups.flatMap(({ hearing }) => [...hearing])) hear(message);
  }

  private server(serverId: number): Server {
    const server = this.servers.get(serverId) ?? {
      exact: new Map(),
      wildcards: new Map(),
      last: new Map(),
      repeating: new Set(),
    };
    this.servers.set(serverId, server);
    return server;
  }
}

const listeningTo = (server: Server, topic: readonly string[]): Listeners[] =>
  [...server.wildcards.values()].filter(({ levels }) => levelsMatch(levels, topic));

/** The topics of a filter nobody listens to any more, unless somebody hears them through another one. */
function forget(server: Server, { filter, levels: wanted }: Listeners): void {
  const isForgotten = (topic: string, levels: readonly string[]) =>
    levelsMatch(wanted, levels) && !server.exact.has(topic) && listeningTo(server, levels).length === 0;
  if (!hasWildcards(filter)) {
    if (isForgotten(filter, wanted)) server.last.delete(filter);
    return;
  }
  for (const [topic, { levels }] of server.last) if (isForgotten(topic, levels)) server.last.delete(topic);
}
