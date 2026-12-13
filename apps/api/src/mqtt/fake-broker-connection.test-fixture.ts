// The `mqtt` client of a connection to a broker in memory. Like Mosquitto and EMQX, the broker sends a live message once
// for every subscription of the client that matches, and what it keeps for every SUBSCRIBE.
import { EventEmitter } from 'node:events';
import { matchesTopicFilter } from './topic-filter';

type Done = (error?: Error | null) => void;

/** What the broker knows, over all connections. */
export class FakeBroker {
  readonly retained = new Map<string, string>();
  /** Filters its access rules refuse. */
  readonly refuses = new Set<string>();
  /** RabbitMQ sends what it keeps only for a filter without wildcards. */
  keepsForWildcards = true;
}

export class FakeBrokerConnection extends EventEmitter {
  connected = false;
  ended = false;
  /** The subscriptions the broker has for this connection, with their QoS. */
  readonly subscriptions = new Map<string, number>();
  /** What it was asked, in order: `+a/b` and `-a/b`. */
  readonly asked: string[] = [];

  constructor(readonly broker: FakeBroker) {
    super();
  }

  open(): this {
    this.connected = true;
    this.emit('connect');
    return this;
  }

  /** The connection breaks; the broker forgets a clean session. */
  close(): void {
    this.connected = false;
    this.subscriptions.clear();
    this.emit('close');
  }

  end(): this {
    this.ended = true;
    this.connected = false;
    this.subscriptions.clear();
    return this;
  }

  subscribe(topic: string | Record<string, { qos: number }>, ...rest: unknown[]): this {
    const given = typeof topic === 'string' ? { [topic]: rest[0] as { qos: number } } : { ...topic };
    delete (given as Record<string, unknown>).resubscribe;
    const done = rest.at(-1) as Done;
    for (const [filter, { qos }] of Object.entries(given)) {
      this.asked.push(`+${filter}`);
      if (this.broker.refuses.has(filter)) return this.answer(done, new Error('Subscribe error: Unspecified error'));
      this.subscriptions.set(filter, qos);
      this.sendRetained(filter);
    }
    return this.answer(done);
  }

  unsubscribe(filter: string, done: Done): this {
    this.asked.push(`-${filter}`);
    this.subscriptions.delete(filter);
    return this.answer(done);
  }

  /** Somebody publishes a message. */
  receive(topic: string, text: string): void {
    for (const filter of [...this.subscriptions.keys()]) {
      if (matchesTopicFilter(filter, topic)) this.message(topic, text, false);
    }
  }

  private answer(done: Done, error: Error | null = null): this {
    setImmediate(() => done(this.connected ? error : new Error('Connection closed')));
    return this;
  }

  private sendRetained(filter: string): void {
    if (!this.broker.keepsForWildcards && /[+#]/.test(filter)) return;
    for (const [topic, text] of this.broker.retained) {
      if (matchesTopicFilter(filter, topic)) setImmediate(() => this.message(topic, text, true));
    }
  }

  private message(topic: string, text: string, retain: boolean): void {
    if (this.connected) this.emit('message', topic, Buffer.from(text), { retain });
  }
}
