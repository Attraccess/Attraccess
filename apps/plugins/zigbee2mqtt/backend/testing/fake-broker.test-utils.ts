// The host's shared MQTT connection over brokers in memory: kept messages, several servers and outages.
import type { PluginMqttClient, PluginMqttMessage } from '@attraccess/plugins-backend-sdk';

type Handler = (message: PluginMqttMessage) => void | Promise<void>;

export const matches = (filter: string, topic: string): boolean => {
  const wanted = filter.split('/');
  const levels = topic.split('/');
  for (const [index, level] of wanted.entries()) {
    if (level === '#') return true;
    if (index >= levels.length || (level !== '+' && level !== levels[index])) return false;
  }
  return wanted.length === levels.length;
};

export class FakeBroker implements PluginMqttClient {
  private readonly retained = new Map<number, Map<string, Buffer>>();
  private readonly subscriptions = new Set<{ serverId: number; filter: string; handler: Handler }>();
  private readonly connections = new Set<{ serverId: number; listener: (connected: boolean) => void }>();
  readonly down = new Set<number>();
  /** Everything the plugin published. */
  readonly published: { serverId: number; topic: string; payload: string }[] = [];
  /** Who answers what the plugin publishes. */
  readonly clients = new Set<(serverId: number, topic: string, payload: string) => void>();

  get subscriptionCount(): number {
    return this.subscriptions.size;
  }

  async subscribe(serverId: number, filter: string, handler: Handler) {
    if (this.down.has(serverId)) throw new Error('not connected');
    const subscription = { serverId, filter, handler };
    this.subscriptions.add(subscription);
    for (const [topic, payload] of this.retained.get(serverId) ?? []) {
      if (matches(filter, topic)) this.hand(subscription, topic, payload, true);
    }
    return { unsubscribe: () => void this.subscriptions.delete(subscription) };
  }

  async publish(serverId: number, topic: string, payload: string | Buffer): Promise<void> {
    if (this.down.has(serverId)) throw new Error('not connected');
    this.published.push({ serverId, topic, payload: payload.toString() });
    this.deliver(serverId, topic, payload.toString());
    for (const client of this.clients) queueMicrotask(() => client(serverId, topic, payload.toString()));
  }

  onConnection(serverId: number, listener: (connected: boolean) => void) {
    const entry = { serverId, listener };
    this.connections.add(entry);
    return () => void this.connections.delete(entry);
  }

  /** A message of anybody else; `retain` keeps it. */
  deliver(serverId: number, topic: string, payload: string, retain = false): void {
    if (retain) {
      const kept = this.retained.get(serverId) ?? new Map<string, Buffer>();
      this.retained.set(serverId, kept);
      if (payload) kept.set(topic, Buffer.from(payload));
      else kept.delete(topic);
    }
    for (const subscription of this.subscriptions) {
      if (subscription.serverId === serverId && matches(subscription.filter, topic)) {
        this.hand(subscription, topic, Buffer.from(payload), false);
      }
    }
  }

  private hand(
    subscription: { serverId: number; handler: Handler },
    topic: string,
    payload: Buffer,
    retained: boolean,
  ) {
    queueMicrotask(() => void subscription.handler({ serverId: subscription.serverId, topic, payload, retained }));
  }

  lose(serverId: number): void {
    this.down.add(serverId);
    for (const entry of this.connections) if (entry.serverId === serverId) entry.listener(false);
  }

  /** The host connects again and subscribes anew, so the broker replays what it keeps. */
  restore(serverId: number): void {
    this.down.delete(serverId);
    for (const entry of this.connections) if (entry.serverId === serverId) entry.listener(true);
    for (const subscription of this.subscriptions) {
      if (subscription.serverId !== serverId) continue;
      for (const [topic, payload] of this.retained.get(serverId) ?? []) {
        if (matches(subscription.filter, topic)) this.hand(subscription, topic, payload, true);
      }
    }
  }
}
