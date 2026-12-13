import type { PluginContext, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';

type Handler = (message: { serverId: number; topic: string; payload: Buffer }) => unknown;

const matches = (filter: string, topic: string): boolean => {
  const [wanted, parts] = [filter.split('/'), topic.split('/')];
  return (
    wanted.every(
      (part, index) => part === '#' || (part === '+' && parts[index] !== undefined) || part === parts[index],
    ) &&
    (wanted.includes('#') || wanted.length === parts.length)
  );
};

/** The host's MQTT access with a broker behind it that keeps everything in this process. */
export class FakeBroker {
  private readonly subscriptions = new Set<{ serverId: number; filter: string; handler: Handler }>();
  private readonly retained = new Map<string, { serverId: number; topic: string; payload: Buffer }>();
  /** Servers that cannot be reached: nothing is subscribed, published or delivered there. */
  readonly down = new Set<number>();

  readonly subscribe = jest.fn(
    async (serverId: number, filter: string, handler: Handler): Promise<PluginMqttSubscription> => {
      this.assertUp(serverId);
      const subscription = { serverId, filter, handler };
      this.subscriptions.add(subscription);
      for (const { serverId: at, topic, payload } of this.retained.values())
        if (at === serverId && matches(filter, topic)) await handler({ serverId, topic, payload });
      return { unsubscribe: () => void this.subscriptions.delete(subscription) } as PluginMqttSubscription;
    },
  );

  readonly publish = jest.fn(async (serverId: number, topic: string, payload: string | Buffer, options?: object) => {
    this.assertUp(serverId);
    await this.deliver(serverId, topic, payload, { retain: (options as { retain?: boolean } | undefined)?.retain });
  });

  private assertUp(serverId: number): void {
    if (this.down.has(serverId)) throw new Error(`MQTT server ${serverId} is down`);
  }

  get mqtt(): PluginContext['mqtt'] {
    return { subscribe: this.subscribe, publish: this.publish } as unknown as PluginContext['mqtt'];
  }

  async deliver(
    serverId: number,
    topic: string,
    payload: string | Buffer,
    { retain = false }: { retain?: boolean } = {},
  ): Promise<void> {
    if (this.down.has(serverId)) return;
    const bytes = Buffer.from(payload);
    if (retain) this.retained.set(`${serverId} ${topic}`, { serverId, topic, payload: bytes });
    await Promise.all(
      [...this.subscriptions]
        .filter((subscription) => subscription.serverId === serverId && matches(subscription.filter, topic))
        .map(({ handler }) => handler({ serverId, topic, payload: bytes })),
    );
  }
}
