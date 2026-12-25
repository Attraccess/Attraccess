import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { MqttServerChangedEvent } from './mqtt-server-changed.event';
import { startTestBroker, type TestBroker } from './servers/mqtt-test-broker.test-fixture';

const NOT_AUTHORIZED = 5;

/**
 * The real mqtt.js over real sockets against a broker that refuses logins (ATT-1900). Only the clock is fake, so the
 * waits between the attempts take no time.
 */
describe('MqttClientService after a refused login', () => {
  let broker: TestBroker;
  let store: FakeMqttServerStore;
  let service: MqttClientService;
  /** What the broker answers the CONNECT with this number. */
  let answer: (attempt: number) => number;

  /** Every state seen between two turns of the event loop. */
  const states = new Set<string>();
  const nextTurn = async () => {
    await new Promise((resolve) => setImmediate(resolve));
    const { state, lastError } = service.connectionState(1);
    states.add(`${state}: ${lastError}`);
  };
  /** Lets the sockets work until `check` holds; the clock stands still. */
  const until = async (check: () => boolean) => {
    for (let turn = 0; turn < 20_000 && !check(); turn++) await nextTurn();
    expect(check()).toBe(true);
  };
  /** Time for whatever a socket would still do. */
  const settle = async () => {
    for (let turn = 0; turn < 200; turn++) await nextTurn();
  };
  const attempts = () => broker.seen.length;
  const refused = (attempt: number) =>
    until(() => attempts() === attempt && service.connectionState(1).state === 'error').then(settle);
  /** The next attempt comes after exactly `ms`. */
  const nextAttemptAfter = async (ms: number) => {
    const before = attempts();
    jest.advanceTimersByTime(ms - 1);
    await settle();
    expect(attempts()).toBe(before);
    jest.advanceTimersByTime(1);
    await until(() => attempts() === before + 1);
    await settle();
  };
  const hold = () => void service.subscribe(1, 'devices/#', 0).catch(() => undefined);

  beforeEach(async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
    for (const level of ['log', 'error', 'debug', 'warn'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    answer = () => NOT_AUTHORIZED;
    broker = await startTestBroker({ returnCode: (attempt) => answer(attempt) });
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: '127.0.0.1', port: broker.port, username: 'u' });
    service = new MqttClientService(
      store,
      new EventEmitter2(),
      { isEncrypted: () => false } as never,
      { mqttServersHealthy: { set: jest.fn() } } as never,
      { time: (_kind: string, _what: string, work: () => unknown) => work() } as never,
    );
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    broker.dropConnections();
    await broker.close();
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('connects, subscribes and publishes once the broker accepts after refusing the first login', async () => {
    answer = (attempt) => (attempt === 1 ? NOT_AUTHORIZED : 0);
    hold();
    await refused(1);
    expect(service.heldConnections()).toEqual([{ serverId: 1, connected: false }]);

    await nextAttemptAfter(5_000);
    await until(() => service.isConnected(1) && broker.subscriptions.length > 0);
    expect(broker.subscriptions).toEqual([{ attempt: 2, topic: 'devices/#' }]);
    expect(service.connectionState(1)).toMatchObject({ state: 'connected', lastError: null });

    await service.publish(1, 'devices/lamp', 'on');
    await until(() => broker.published.length > 0);
    expect(broker.published).toEqual([{ topic: 'devices/lamp', payload: 'on' }]);
  });

  it('comes back after a broker that restarts refuses the first reconnect', async () => {
    answer = (attempt) => (attempt === 2 ? NOT_AUTHORIZED : 0);
    hold();
    await until(() => broker.subscriptions.length === 1);
    broker.dropConnections();
    await until(() => !service.isConnected(1));
    await settle();

    // An ordinary drop keeps its usual interval.
    await nextAttemptAfter(5_000);
    await refused(2);
    await nextAttemptAfter(5_000);
    await until(() => broker.subscriptions.length === 2);
    expect(broker.subscriptions[1]).toEqual({ attempt: 3, topic: 'devices/#' });
  });

  it('waits longer after every refusal, up to a minute, with the refusal as the state, until a connect', async () => {
    let accepted = false;
    answer = () => (accepted ? 0 : NOT_AUTHORIZED);
    hold();
    await refused(1);
    states.clear();
    for (const wait of [5_000, 10_000, 20_000, 40_000, 60_000, 60_000]) await nextAttemptAfter(wait);
    // Also during the attempts: it never goes back to connecting.
    expect([...states]).toEqual(['error: Connection refused: Not authorized']);

    accepted = true;
    await nextAttemptAfter(60_000);
    await until(() => service.isConnected(1));
    accepted = false;
    broker.dropConnections();
    await until(() => !service.isConnected(1));
    await settle();
    await nextAttemptAfter(5_000);
    // The connect started the waits over.
    await nextAttemptAfter(5_000);
    await nextAttemptAfter(10_000);
  });

  describe('stops trying at once', () => {
    const neverAgain = async () => {
      await settle();
      const before = attempts();
      jest.advanceTimersByTime(10 * 60_000);
      await settle();
      expect(attempts()).toBe(before);
      expect(jest.getTimerCount()).toBe(0);
    };

    beforeEach(async () => {
      hold();
      await refused(1);
      // The first wait for a connection ends; the connection goes on trying.
      await nextAttemptAfter(5_000);
      jest.advanceTimersByTime(5_000);
      await settle();
    });

    it('on shutdown', async () => {
      await service.onModuleDestroy();
      await neverAgain();
    });

    it('when the server is deleted', async () => {
      await store.deleteServer(1);
      await service.onServerChanged(new MqttServerChangedEvent(1));
      await neverAgain();
    });

    it.each([
      ['edited', () => service.onServerChanged(new MqttServerChangedEvent(1))],
      ['refreshed', () => service.refreshConnection(1)],
    ])('when the server is %s: one new connection takes over', async (_what, change) => {
      answer = () => 0;
      const before = attempts();
      await change();
      await until(() => service.isConnected(1));
      // Longer than the old connection would have waited, shorter than the keepalive.
      jest.advanceTimersByTime(45_000);
      await settle();
      expect(attempts()).toBe(before + 1);
      expect(service.isConnected(1)).toBe(true);
    });
  });

  it('drops a connection opened only for a publish after 10 s', async () => {
    const publishing = service.publish(1, 'a/b', 'x').then(
      () => null,
      (error: Error) => error,
    );
    await until(() => attempts() === 1);
    await settle();
    await nextAttemptAfter(5_000);
    jest.advanceTimersByTime(5_000);
    expect((await publishing)?.message).toContain('Timeout connecting');
    jest.advanceTimersByTime(10 * 60_000);
    await settle();
    expect(attempts()).toBe(2);
    expect(jest.getTimerCount()).toBe(0);
  });
});
