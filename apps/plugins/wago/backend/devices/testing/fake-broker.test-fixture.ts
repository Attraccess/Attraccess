import type { PluginContext, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';

type Handler = (message: { topic: string; payload: Buffer }) => unknown;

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
  private readonly retained = new Map<string, Buffer>();

  readonly subscribe = jest.fn(
    async (serverId: number, filter: string, handler: Handler): Promise<PluginMqttSubscription> => {
      const subscription = { serverId, filter, handler };
      this.subscriptions.add(subscription);
      for (const [topic, payload] of this.retained) if (matches(filter, topic)) await handler({ topic, payload });
      return { unsubscribe: () => void this.subscriptions.delete(subscription) } as PluginMqttSubscription;
    },
  );

  readonly publish = jest.fn((serverId: number, topic: string, payload: string | Buffer, options?: object) =>
    this.deliver(serverId, topic, payload, { retain: (options as { retain?: boolean } | undefined)?.retain }),
  );

  get mqtt(): PluginContext['mqtt'] {
    return { subscribe: this.subscribe, publish: this.publish } as unknown as PluginContext['mqtt'];
  }

  async deliver(
    serverId: number,
    topic: string,
    payload: string | Buffer,
    { retain = false }: { retain?: boolean } = {},
  ): Promise<void> {
    const bytes = Buffer.from(payload);
    if (retain) this.retained.set(topic, bytes);
    await Promise.all(
      [...this.subscriptions]
        .filter((subscription) => subscription.serverId === serverId && matches(subscription.filter, topic))
        .map(({ handler }) => handler({ topic, payload: bytes })),
    );
  }
}
