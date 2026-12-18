// An MQTT broker in memory, behind the methods of `MqttClientService` that HTTP and MQTT devices use. Like Mosquitto, it
// sends a message once for every subscription that matches; as in the service, it only has the ones no other covers. It
// keeps retained messages and sends them again for every new subscription.
import { EventEmitter2 } from '@nestjs/event-emitter';
import type { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../../mqtt/mqtt-connection.event';
import { MqttMessageEvent } from '../../../mqtt/mqtt-message.event';
import { payloadOf } from '../../../mqtt/mqtt-payload';
import { coversTopicFilter, matchesTopicFilter } from '../../../mqtt/topic-filter';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';

export interface Published {
  serverId: number;
  topic: string;
  payload: string;
  options: unknown;
  completion: unknown;
}

type Server = { connected: boolean; filters: Map<string, number>; retained: Map<string, string> };

export class FakeMqttBroker {
  readonly events = new EventEmitter2();
  readonly published: Published[] = [];
  readonly connects: [serverId: number, keepTrying: boolean][] = [];
  /** What a device does when it gets a message. */
  onPublish: (message: Published) => Promise<void> | void = () => undefined;
  private readonly servers = new Map<number, Server>();

  readonly client = {
    connect: async (serverId: number, keepTrying = true) => {
      this.connects.push([serverId, keepTrying]);
      if (!this.server(serverId).connected) throw new Error('Timeout connecting to MQTT server');
    },
    isConnected: (serverId: number) => this.server(serverId).connected,
    isSubscribed: (serverId: number, filter: string) => this.server(serverId).filters.has(filter),
    subscribe: async (
      serverId: number,
      filter: string,
      _qos?: number,
      required = false,
      { kept = true }: { kept?: boolean } = {},
    ) => {
      const server = this.server(serverId);
      if (required && !server.connected) throw new Error('Timeout connecting to MQTT server');
      server.filters.set(filter, (server.filters.get(filter) ?? 0) + 1);
      if (kept && server.filters.get(filter) === 1) this.sendRetained(serverId, filter);
    },
    unsubscribe: async (serverId: number, filter: string) => {
      const { filters } = this.server(serverId);
      const left = (filters.get(filter) ?? 0) - 1;
      if (left > 0) filters.set(filter, left);
      else filters.delete(filter);
    },
    requestRetained: async (serverId: number, filter: string) => this.sendRetained(serverId, filter),
    publish: async (serverId: number, topic: string, payload: string, options?: unknown, completion?: unknown) => {
      if (!this.server(serverId).connected) throw new Error('Timeout connecting to MQTT server');
      const message = { serverId, topic, payload, options, completion };
      this.published.push(message);
      await this.onPublish(message);
    },
  };

  constructor(...serverIds: number[]) {
    for (const id of serverIds) this.server(id).connected = true;
  }

  get service(): MqttClientService {
    return this.client as unknown as MqttClientService;
  }

  /** The service on top of this broker, hearing its events as Nest would pass them on. */
  topics(): MqttTopicsService {
    const topics = new MqttTopicsService(this.service);
    this.events.on(MqttConnectionEvent.EVENT_NAME, (event: MqttConnectionEvent) => topics.connectionChanged(event));
    this.events.on(MqttMessageEvent.EVENT_NAME, (event: MqttMessageEvent) => topics.messageReceived(event));
    return topics;
  }

  filters(serverId: number): string[] {
    return [...this.server(serverId).filters.keys()];
  }

  send(serverId: number, topic: string, payload: unknown, retain = false): void {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const server = this.server(serverId);
    if (retain) server.retained.set(topic, text);
    if (!server.connected) return;
    // A broker marks only what it sends for a new subscription as retained.
    for (const filter of this.subscribed(serverId)) {
      if (matchesTopicFilter(filter, topic)) this.deliver(serverId, topic, text, false);
    }
  }

  disconnect(serverId: number): void {
    this.server(serverId).connected = false;
    this.events.emit(MqttConnectionEvent.EVENT_NAME, new MqttConnectionEvent(serverId, false));
  }

  reconnect(serverId: number): void {
    const server = this.server(serverId);
    server.connected = true;
    this.events.emit(MqttConnectionEvent.EVENT_NAME, new MqttConnectionEvent(serverId, true));
    for (const filter of server.filters.keys()) this.sendRetained(serverId, filter);
  }

  /** The filters the broker knows: all that are wanted, without the covered ones. */
  subscribed(serverId: number): string[] {
    const wanted = this.filters(serverId);
    return wanted.filter((filter) => !wanted.some((other) => coversTopicFilter(other, filter)));
  }

  private server(id: number): Server {
    const server = this.servers.get(id) ?? { connected: false, filters: new Map(), retained: new Map() };
    this.servers.set(id, server);
    return server;
  }

  private sendRetained(serverId: number, filter: string): void {
    const { connected, retained } = this.server(serverId);
    if (!connected) return;
    for (const [topic, text] of retained) {
      if (matchesTopicFilter(filter, topic)) setImmediate(() => this.deliver(serverId, topic, text, true));
    }
  }

  private deliver(serverId: number, topic: string, text: string, retained: boolean): void {
    const event = new MqttMessageEvent(serverId, topic, payloadOf(text), Buffer.from(text), retained);
    this.events.emit(MqttMessageEvent.EVENT_NAME, event);
  }
}
