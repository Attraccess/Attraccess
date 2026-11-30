import { EventEmitter } from 'node:events';
import type { ScadaFeedRecord } from '@attraccess/application-models';
import { ScadaFeedRunner, type ScadaFeedRunnerDependencies } from './scada-feed-runner';
import type { ScadaLeaderLease } from './scada-leader-lock.port';
import { SCADA_TIMING_DEFAULTS } from './scada-timing';

class FakeClient extends EventEmitter {
  connected = true;
  async subscribeAsync() {
    return [];
  }
  async publishAsync() {
    return undefined;
  }
  async endAsync() {
    this.connected = false;
  }
  end() {
    this.connected = false;
  }
}

const TARGET = {
  feed: { mqttServerId: 1, groupId: 'g', edgeNodeId: 'n', primaryHostId: null, revision: 1 } as ScadaFeedRecord,
  server: { id: 1, host: 'broker', port: 1883, useTls: false, clientId: null } as never,
};

const createRunner = (overrides: Partial<ScadaFeedRunnerDependencies> = {}) =>
  new ScadaFeedRunner(TARGET, {
    store: { nextBdSeq: async () => 1, writeStatus: async () => undefined } as never,
    lock: { tryAcquire: async () => ({ release: async () => undefined }) },
    connect: () => new FakeClient() as never,
    source: () => ({ full: async () => ({ node: new Map(), devices: new Map(), completePrefixes: [] }) }) as never,
    instanceId: 'test',
    timing: SCADA_TIMING_DEFAULTS,
    logger: { log: () => undefined, warn: () => undefined, error: () => undefined },
    ...overrides,
  });

describe('ScadaFeedRunner stops', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('gives up a lead it got while stopping and leaves no timer behind', async () => {
    let grant!: (lease: ScadaLeaderLease) => void;
    const release = jest.fn(async () => undefined);
    const connect = jest.fn(() => new FakeClient() as never);
    const runner = createRunner({
      lock: { tryAcquire: () => new Promise<ScadaLeaderLease>((resolve) => (grant = resolve)) },
      connect,
    });

    const started = runner.start();
    await jest.advanceTimersByTimeAsync(0);
    const stopped = runner.stop();
    grant({ release });
    await started;
    await stopped;

    expect(release).toHaveBeenCalledTimes(1);
    expect(runner.isLeader).toBe(false);
    expect(connect).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('ScadaFeedRunner reconnects', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const start = async () => {
    const clients: { client: FakeClient; at: number }[] = [];
    const runner = createRunner({
      connect: () => {
        const client = new FakeClient();
        clients.push({ client, at: Date.now() });
        return client as never;
      },
    });
    await runner.start();
    /** Connects the newest client, keeps it for `upMs`, drops it and returns the wait until the next attempt. */
    const dropAfter = async (upMs: number): Promise<number> => {
      const { client } = clients[clients.length - 1];
      client.emit('connect');
      await jest.advanceTimersByTimeAsync(upMs);
      const dropped = Date.now();
      const before = clients.length;
      client.emit('close');
      while (clients.length === before) await jest.advanceTimersByTimeAsync(100);
      return clients[clients.length - 1].at - dropped;
    };
    return { runner, dropAfter };
  };

  it('backs off while connections keep being thrown off right after their birth', async () => {
    const { runner, dropAfter } = await start();

    const waits = [await dropAfter(500), await dropAfter(500), await dropAfter(500), await dropAfter(500)];

    expect(waits).toEqual([1000, 2000, 4000, 8000]);
    await runner.stop();
  });

  it('starts over quickly after a connection that lasted', async () => {
    const { runner, dropAfter } = await start();
    await dropAfter(500);
    await dropAfter(500);

    expect(await dropAfter(SCADA_TIMING_DEFAULTS.reconnectMaxMs)).toBe(1000);
    await runner.stop();
  });
});
