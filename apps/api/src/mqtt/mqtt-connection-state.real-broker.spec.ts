import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { startTestBroker, type TestBroker } from './servers/mqtt-test-broker.test-fixture';

jest.setTimeout(30_000);

/** The real mqtt.js against a broker that refuses every login: its error, close and reconnect order. */
describe('MqttClientService connection state with a refusing broker (ATT-530)', () => {
  let broker: TestBroker;
  let service: MqttClientService;

  const until = async (check: () => boolean, ms: number) => {
    const deadline = Date.now() + ms;
    while (!check() && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 50));
  };

  beforeEach(async () => {
    for (const level of ['log', 'error', 'debug', 'warn'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    broker = await startTestBroker({ returnCode: 5 });
    const store = new FakeMqttServerStore();
    await store.createServer({ name: 'Refusing', host: '127.0.0.1', port: broker.port, username: 'u' });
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
    await broker.close();
    jest.restoreAllMocks();
  });

  it('ends in the refusal as the error and does not go back to connecting afterwards', async () => {
    void service.subscribe(1, 'devices/#', 0).catch(() => undefined);
    await until(() => service.connectionState(1).state === 'error', 5_000);
    expect(service.connectionState(1)).toMatchObject({
      state: 'error',
      lastError: expect.stringContaining('Not authorized'),
    });

    // mqtt.js closes the connection with the refusal (before or after the error event) and waits for the next attempt.
    const seen = new Set<string>();
    // Long enough for the second attempt, 5 s after the first.
    const deadline = Date.now() + 6_500;
    while (Date.now() < deadline) {
      seen.add(service.connectionState(1).state);
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(broker.seen.length).toBe(2);
    expect([...seen]).toEqual(['error']);
  });
});
