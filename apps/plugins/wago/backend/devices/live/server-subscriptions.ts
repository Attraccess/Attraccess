import type { PluginContext, PluginMqttMessage, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';

type Server = {
  topic: string;
  /** In place; the host restores it by itself when the server comes back. */
  subscription: PluginMqttSubscription | null;
  /** The last try failed; null before the first answer. */
  failed: boolean | null;
  /** The running try, and the one after it. */
  trying: Promise<void> | null;
  next: Promise<void> | null;
};

const UNTRIED = { subscription: null, failed: null, trying: null, next: null };

type Listener = {
  onMessage(serverId: number, message: PluginMqttMessage): void | Promise<void>;
  /** A server does not answer any more, with the reason, or it does (null). */
  onServer(serverId: number, error: unknown): void;
};

/** One subscription per MQTT server, each on its own: a server that fails changes nothing about the others. */
export class ServerSubscriptions {
  private readonly servers = new Map<number, Server>();

  constructor(
    private readonly mqtt: Pick<PluginContext['mqtt'], 'subscribe'>,
    private readonly listener: Listener,
  ) {}

  isFailed(serverId: number): boolean {
    return this.servers.get(serverId)?.failed ?? false;
  }

  /** Some server has its subscription, or there is none to subscribe at. */
  get working(): boolean {
    return this.servers.size === 0 || [...this.servers.values()].some(({ subscription }) => subscription !== null);
  }

  /** Subscribes anew at exactly these servers. Resolves once each of them answered or failed. */
  async follow(serverIds: ReadonlySet<number>, topic: string): Promise<void> {
    for (const serverId of this.servers.keys()) if (!serverIds.has(serverId)) this.drop(serverId);
    await Promise.all(
      [...serverIds].map((serverId) => {
        const server = this.servers.get(serverId) ?? { topic, ...UNTRIED };
        this.servers.set(serverId, server);
        server.topic = topic;
        return this.subscribe(serverId, server);
      }),
    );
  }

  retryFailed(): void {
    for (const [serverId, server] of this.servers)
      if (server.failed && !server.trying) void this.subscribe(serverId, server);
  }

  stop(): void {
    for (const serverId of this.servers.keys()) this.drop(serverId);
  }

  private drop(serverId: number): void {
    this.servers.get(serverId)?.subscription?.unsubscribe();
    this.servers.delete(serverId);
  }

  private subscribe(serverId: number, server: Server): Promise<void> {
    if (!server.trying) return this.start(serverId, server);
    // The running try may have begun with an older topic. One more is enough for everybody who asks meanwhile.
    server.next ??= server.trying.then(() => {
      server.next = null;
      return this.start(serverId, server);
    });
    return server.next;
  }

  private start(serverId: number, server: Server): Promise<void> {
    server.trying = this.attempt(serverId, server).finally(() => {
      server.trying = null;
    });
    return server.trying;
  }

  private async attempt(serverId: number, server: Server): Promise<void> {
    const isCurrent = () => this.servers.get(serverId) === server;
    if (!isCurrent()) return;
    let error: unknown = null;
    try {
      const subscription = await this.mqtt.subscribe(serverId, server.topic, (message) =>
        this.listener.onMessage(serverId, message),
      );
      if (!isCurrent()) return subscription.unsubscribe();
      // The old one goes once the new one is in place, so no message is missed in between.
      server.subscription?.unsubscribe();
      server.subscription = subscription;
    } catch (reason) {
      error = reason ?? new Error('no reason given');
    }
    if (isCurrent()) this.settle(serverId, server, error);
  }

  private settle(serverId: number, server: Server, error: unknown): void {
    const failed = error !== null;
    if (server.failed === failed) return;
    server.failed = failed;
    this.listener.onServer(serverId, error);
  }
}
