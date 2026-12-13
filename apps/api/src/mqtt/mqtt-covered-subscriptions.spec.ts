import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as mqtt from 'mqtt';
import { FakeBroker, FakeBrokerConnection } from './fake-broker-connection.test-fixture';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { MqttMessageEvent } from './mqtt-message.event';
import { MqttServerChangedEvent } from './mqtt-server-changed.event';
import { coversTopicFilter, matchesTopicFilter } from './topic-filter';

jest.mock('mqtt', () => ({ connect: jest.fn() }));

const settled = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('overlapping topic filters on the shared connection', () => {
  let broker: FakeBroker;
  let connections: FakeBrokerConnection[];
  let store: FakeMqttServerStore;
  let service: MqttClientService;
  let events: EventEmitter2;
  let heard: string[];

  const connection = () => connections.at(-1) as FakeBrokerConnection;
  const filters = () => [...connection().subscriptions.keys()].sort();
  const hears = (topic: string, text = 'press') => {
    heard = [];
    connection().receive(topic, text);
    return heard;
  };

  beforeEach(async () => {
    for (const level of ['log', 'error', 'debug', 'warn'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    [broker, connections, heard] = [new FakeBroker(), [], []];
    jest.mocked(mqtt.connect).mockImplementation((() => {
      const opened = new FakeBrokerConnection(broker);
      connections.push(opened);
      setImmediate(() => opened.open());
      return opened;
    }) as never);
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: 'broker', port: 1883 });
    events = new EventEmitter2();
    service = new MqttClientService(
      store,
      events,
      { isEncrypted: () => true, decrypt: (value: string) => value } as never,
      { mqttServersHealthy: { set: jest.fn() } } as never,
      { time: (_kind: string, _what: string, work: () => unknown) => work() } as never,
    );
    events.on(MqttServerChangedEvent.EVENT_NAME, (event: MqttServerChangedEvent) => service.onServerChanged(event));
    events.on(MqttMessageEvent.EVENT_NAME, ({ topic, payload, retained }: MqttMessageEvent) =>
      heard.push(`${topic}=${payload}${retained ? ' (kept)' : ''}`),
    );
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  it.each([
    ['the wider one first', ['plug/#', 'plug/sensor', 'plug/+']],
    ['the wider one last', ['plug/sensor', 'plug/+', 'plug/#']],
  ])('brings a live message once: %s', async (_name, wanted) => {
    for (const filter of wanted) await service.subscribe(1, filter, undefined, true);
    expect(filters()).toEqual(['plug/#']);
    expect(hears('plug/sensor')).toEqual(['plug/sensor=press']);
    // Two equal messages are two messages.
    connection().receive('plug/sensor', 'press');
    expect(heard).toHaveLength(2);
    expect(service.isSubscribed(1, 'plug/sensor')).toBe(true);
  });

  it('takes the wider filter before it lets go of the covered one, and the other way round', async () => {
    await service.subscribe(1, 'plug/sensor');
    await service.subscribe(1, 'plug/#');
    await service.unsubscribe(1, 'plug/#');
    expect(connection().asked).toEqual(['+plug/sensor', '+plug/#', '-plug/sensor', '+plug/sensor', '-plug/#']);
    expect(filters()).toEqual(['plug/sensor']);
    await service.unsubscribe(1, 'plug/sensor');
    expect(filters()).toEqual([]);
  });

  it('keeps the covered filters when the broker refuses the wider one', async () => {
    broker.refuses.add('#');
    await service.subscribe(1, 'plug/sensor');
    await expect(service.subscribe(1, '#', undefined, true)).rejects.toThrow('Subscribe error');
    await service.subscribe(1, 'plug/state', undefined, true);
    expect(filters()).toEqual(['plug/sensor', 'plug/state']);
    expect(connection().asked).not.toContain('-plug/sensor');
    // Asked for once more, it is tried once more.
    broker.refuses.clear();
    await service.subscribe(1, '#', undefined, true);
    expect(filters()).toEqual(['#']);
  });

  it('serves a refused filter through a wider one', async () => {
    broker.refuses.add('plug/sensor');
    await expect(service.subscribe(1, 'plug/sensor', undefined, true)).rejects.toThrow('Subscribe error');
    await service.subscribe(1, 'plug/#', undefined, true);
    await service.subscribe(1, 'plug/sensor', undefined, true);
    await service.requestRetained(1, 'plug/sensor');
    expect(hears('plug/sensor')).toHaveLength(1);
  });

  it('finds out again after a reconnect what the broker refuses', async () => {
    await service.subscribe(1, '#');
    await service.subscribe(1, 'plug/sensor');
    broker.refuses.add('#');
    connection().close();
    connection().open();
    await settled();
    expect(filters()).toEqual(['plug/sensor']);
  });

  it('gives the wider one the highest QoS of what it covers', async () => {
    await service.subscribe(1, 'plug/#', 0);
    await service.subscribe(1, 'plug/sensor', 2);
    expect([...connection().subscriptions]).toEqual([['plug/#', 2]]);
    await service.subscribe(1, 'plug/state', 1);
    await service.unsubscribe(1, 'plug/sensor', 2);
    // A lower one would have the broker send everything it keeps again.
    expect([...connection().subscriptions]).toEqual([['plug/#', 2]]);
  });

  it.each([
    ['for wildcards too', true],
    ['only for exact topics, as RabbitMQ', false],
  ])('brings what the broker keeps for a covered filter: %s', async (_name, keepsForWildcards) => {
    broker.keepsForWildcards = keepsForWildcards;
    broker.retained.set('plug/sensor', 'kept').set('plug/other', 'other');
    await service.subscribe(1, 'plug/#');
    await settled();
    heard = [];
    await service.subscribe(1, 'plug/sensor');
    await settled();
    // Nothing of the other topics: it would not be news to whoever listens there.
    expect(heard).toEqual(['plug/sensor=kept (kept)']);
    expect(filters()).toEqual(['plug/#']);
    heard = [];
    await service.requestRetained(1, 'plug/sensor');
    await settled();
    expect(heard).toEqual(['plug/sensor=kept (kept)']);
    expect(hears('plug/sensor')).toHaveLength(1);
    connection().close();
    heard = [];
    connection().open();
    await settled();
    expect(heard).toContain('plug/sensor=kept (kept)');
    expect(filters()).toEqual(['plug/#']);
  });

  it('asks for nothing when a covered filter wants only what comes from now on', async () => {
    broker.retained.set('plug/reply', 'kept');
    await service.subscribe(1, 'plug/#');
    await settled();
    heard = [];
    await service.subscribe(1, 'plug/reply', undefined, true, { kept: false });
    await settled();
    expect(heard).toEqual([]);
    expect(connection().asked).toEqual(['+plug/#']);
  });

  it('keeps shared subscriptions and the topics of the broker apart', async () => {
    for (const filter of ['#', '$SYS/uptime', '$share/a/plug/#', '$share/a/plug/sensor']) {
      await service.subscribe(1, filter);
    }
    expect(filters()).toEqual(['#', '$SYS/uptime', '$share/a/plug/#', '$share/a/plug/sensor']);
  });

  it('takes the same filters to an edited server', async () => {
    for (const filter of ['plug/sensor', 'plug/#', 'door']) await service.subscribe(1, filter);
    await store.updateServer(1, { host: 'new' });
    events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
    await settled();
    expect(connections).toHaveLength(2);
    expect(filters()).toEqual(['door', 'plug/#']);
  });

  it('answers a covered filter that waits while the connection breaks, and has it afterwards', async () => {
    await service.subscribe(1, 'door');
    const subscribed = Promise.allSettled([
      service.subscribe(1, 'plug/#', undefined, true),
      service.subscribe(1, 'plug/sensor', undefined, true),
    ]);
    await new Promise<void>((resolve) => queueMicrotask(resolve));
    while (!connection().asked.includes('+plug/#')) await Promise.resolve();
    connection().close();
    expect((await subscribed).map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    connection().open();
    await settled();
    expect(filters()).toEqual(['door', 'plug/#']);
  });

  it('does not count on the old subscriptions before a new connection is set up', async () => {
    await service.subscribe(1, 'plug/#', undefined, true);
    connection().close();
    // The client library says so before it tells that it is connected.
    connection().connected = true;
    let isServed = false;
    const reply = service.subscribe(1, 'plug/reply', undefined, true).then(() => (isServed = true));
    await settled();
    expect(isServed).toBe(false);
    connection().open();
    await reply;
    expect(filters()).toEqual(['plug/#']);
  });

  it('ends with exactly the filters nothing covers, whatever comes and goes at once', async () => {
    const all = ['#', 'a/#', 'a/+', 'a/b', 'a/b/#', 'a/b/c', '+/b', 'c', '+', 'a'];
    // The same numbers in every run.
    let seed = 7;
    const random = (below: number) => (seed = (seed * 16_807) % 2_147_483_647) % below;
    const wanted: string[] = [];
    const running: Promise<void>[] = [];
    for (let step = 0; step < 400; step += 1) {
      const filter = all[random(all.length)];
      const at = wanted.indexOf(filter);
      if (at >= 0 && random(3) > 0) {
        wanted.splice(at, 1);
        running.push(service.unsubscribe(1, filter));
      } else if (at < 0) {
        wanted.push(filter);
        running.push(service.subscribe(1, filter));
      }
      if (step === 200) {
        await new Promise(setImmediate);
        connection().close();
        connection().open();
      }
      if (random(4) > 0) continue;
      await new Promise(setImmediate);
      if (step % 20 > 0) continue;
      await Promise.all(running.splice(0));
      await settled();
      const uncovered = wanted.filter((one) => !wanted.some((other) => coversTopicFilter(other, one)));
      expect(filters()).toEqual(uncovered.sort());
    }
    await Promise.all(running);
    for (const topic of ['a/b', 'a/b/c', 'a', 'c']) {
      if (wanted.some((filter) => matchesTopicFilter(filter, topic))) expect(hears(topic)).not.toEqual([]);
    }
  });
});
