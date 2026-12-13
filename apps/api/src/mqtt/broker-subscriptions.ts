// Brings the subscriptions the broker has for the shared connections in line with the wanted topic filters. The requests
// to one server run one after another, so what is wanted last always wins.
import type { MqttClient } from 'mqtt';
import {
  planSubscriptions,
  type PlannedSubscription,
  type SubscriptionQos,
  type TopicSubscription,
  type WantedFilters,
} from './subscription-plan';

/** What did not work, per topic filter. */
export type SubscriptionFailures = ReadonlyMap<string, Error>;

interface Connection {
  client: MqttClient;
  /** Nobody wants these any more, but the broker still has them. */
  left: Map<string, SubscriptionQos>;
  /** The last run; the next one begins after it. */
  last: Promise<unknown>;
  /** A run that has not begun yet: it takes along whatever changes until then. */
  next: Promise<SubscriptionFailures> | null;
}

interface Context {
  wanted(serverId: number): WantedFilters;
  defaultQos(serverId: number): Promise<SubscriptionQos>;
  /** Measures a request to the broker. */
  timed(request: () => Promise<void>): Promise<void>;
  warn(message: string): void;
}

export class BrokerSubscriptions {
  private readonly connections = new Map<number, Connection>();

  constructor(private readonly context: Context) {}

  /** The broker knows nothing of a new connection, not even what it refused before. */
  connected(serverId: number, client: MqttClient, defaultQos: SubscriptionQos): Promise<SubscriptionFailures> {
    this.disconnected(serverId);
    for (const subscription of this.context.wanted(serverId).values()) {
      subscription.refused = undefined;
      subscription.wantsKept = true;
    }
    const connection = this.create(serverId, client);
    const run = this.run(serverId, connection, defaultQos);
    connection.last = run;
    return run;
  }

  /** Until the next connection the broker sends nothing. */
  disconnected(serverId: number): void {
    this.connections.delete(serverId);
    for (const subscription of this.context.wanted(serverId).values()) subscription.effectiveQos = undefined;
  }

  /** A filter somebody wants anew, possibly before the broker heard that nobody did. */
  joined(serverId: number, filter: string, subscription: TopicSubscription): void {
    const left = this.connections.get(serverId)?.left;
    subscription.effectiveQos = left?.get(filter);
    left?.delete(filter);
  }

  /** A filter nobody wants any more. */
  leave(serverId: number, client: MqttClient, filter: string, { effectiveQos }: TopicSubscription): void {
    if (effectiveQos === undefined) return;
    (this.connections.get(serverId) ?? this.create(serverId, client)).left.set(filter, effectiveQos);
  }

  /** Resolves once the broker answered to everything that is wanted now. */
  sync(serverId: number, client: MqttClient): Promise<SubscriptionFailures> {
    const connection = this.connections.get(serverId) ?? this.create(serverId, client);
    connection.client = client;
    if (connection.next) return connection.next;
    const next = connection.last.then(async () => {
      connection.next = null;
      return this.run(serverId, connection, await this.context.defaultQos(serverId));
    });
    connection.next = next;
    connection.last = next.catch(() => undefined);
    return next;
  }

  private create(serverId: number, client: MqttClient): Connection {
    const connection = { client, left: new Map(), last: Promise.resolve(), next: null };
    this.connections.set(serverId, connection);
    return connection;
  }

  private async run(
    serverId: number,
    connection: Connection,
    defaultQos: SubscriptionQos,
  ): Promise<SubscriptionFailures> {
    const failures = new Map<string, Error>();
    while (this.isUsable(serverId, connection)) {
      const { subscribe, release } = planSubscriptions(this.context.wanted(serverId), defaultQos, failures);
      if (subscribe.length > 0) {
        await Promise.all(subscribe.map((one) => this.subscribe(serverId, connection, one, failures)));
        continue;
      }
      const left = [...connection.left.keys()];
      if (release.length + left.length === 0) break;
      connection.left.clear();
      await Promise.all([
        ...release.map((one) => this.release(connection, one)),
        ...left.map((filter) =>
          unsubscribed(connection.client, filter).catch((error: Error) => void failures.set(filter, error)),
        ),
      ]);
    }
    return failures;
  }

  private isUsable(serverId: number, connection: Connection): boolean {
    return this.connections.get(serverId) === connection && connection.client.connected;
  }

  private async subscribe(
    serverId: number,
    connection: Connection,
    { filter, subscription, qos, ownQos }: PlannedSubscription,
    failures: Map<string, Error>,
  ): Promise<void> {
    const { effectiveQos, wantsKept } = subscription;
    const isKnown = effectiveQos !== undefined;
    subscription.wantsKept = false;
    try {
      await this.context.timed(() => subscribed(connection.client, filter, qos, isKnown && wantsKept));
    } catch (error) {
      subscription.wantsKept ||= wantsKept;
      failures.set(filter, error as Error);
      // Without a connection it was not the broker that said no.
      if (!isKnown && this.isUsable(serverId, connection)) subscription.refused = error as Error;
      return;
    }
    if (this.connections.get(serverId) !== connection) return;
    const wanted = this.context.wanted(serverId).get(filter);
    if (wanted) Object.assign(wanted, { effectiveQos: qos, ownQos });
    else connection.left.set(filter, qos);
  }

  /**
   * Lets go of a covered filter. Whoever waits for what the broker keeps gets it by subscribing to the filter itself,
   * right before: a SUBSCRIBE of the covering one brings everything below it, and nothing at all on RabbitMQ. Both
   * packets go out together, so the broker has no time to send a live message for both filters.
   */
  private async release({ client }: Connection, { filter, subscription, ownQos }: PlannedSubscription): Promise<void> {
    const { wantsKept } = subscription;
    subscription.wantsKept = false;
    subscription.effectiveQos = undefined;
    const requests = [
      ...(wantsKept ? [this.context.timed(() => subscribed(client, filter, ownQos))] : []),
      unsubscribed(client, filter),
    ];
    for (const result of await Promise.allSettled(requests)) {
      if (result.status === 'rejected') this.context.warn(`The MQTT topic ${filter}: ${String(result.reason)}`);
    }
  }
}

function subscribed(client: MqttClient, filter: string, qos: SubscriptionQos, repeated = false): Promise<void> {
  return new Promise((resolve, reject) => {
    const done = (error?: Error | null) => (error ? reject(error) : resolve());
    // Says that the same filter once more is meant; the client library may drop it otherwise.
    if (repeated) client.subscribe(Object.assign({ [filter]: { qos } }, { resubscribe: true }), done);
    else client.subscribe(filter, { qos }, done);
  });
}

function unsubscribed(client: MqttClient, filter: string): Promise<void> {
  return new Promise((resolve, reject) => {
    client.unsubscribe(filter, (error) => (error ? reject(error) : resolve()));
  });
}
