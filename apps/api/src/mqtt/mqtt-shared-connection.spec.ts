import type { MqttServerRecord } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as mqtt from 'mqtt';
import { EventEmitter } from 'node:events';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { MqttConnectionEvent } from './mqtt-connection.event';
import { MqttServerChangedEvent } from './mqtt-server-changed.event';

jest.mock('mqtt', () => ({ connect: jest.fn() }));

/** A broker connection that answers at once. */
class FakeConnection extends EventEmitter {
  connected = false;
  readonly end = jest.fn();
  readonly subscribe = jest.fn((...given: unknown[]) => (given.at(-1) as () => void)());
  readonly unsubscribe = jest.fn((_topic: string, done: () => void) => done());

  open(): void {
    this.connected = true;
    this.emit('connect');
  }

  close(): void {
    this.connected = false;
    this.emit('close');
  }
}

describe('the shared connection to an MQTT server', () => {
  let store: FakeMqttServerStore;
  let events: EventEmitter2;
  let service: MqttClientService;
  let connections: FakeConnection[];
  let told: boolean[];
  let opens: boolean;

  beforeEach(async () => {
    for (const level of ['log', 'error', 'debug', 'warn'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    connections = [];
    told = [];
    opens = true;
    jest.mocked(mqtt.connect).mockClear();
    jest.mocked(mqtt.connect).mockImplementation((() => {
      const connection = new FakeConnection();
      connections.push(connection);
      if (opens) setImmediate(() => connection.open());
      return connection;
    }) as never);
    store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: 'old', port: 1883 });
    events = new EventEmitter2();
    service = new MqttClientService(
      store,
      events,
      { isEncrypted: () => true, decrypt: (value: string) => value } as never,
      { mqttServersHealthy: { set: jest.fn() } } as never,
      { time: (_kind: string, _what: string, work: () => unknown) => work() } as never,
    );
    events.on(MqttServerChangedEvent.EVENT_NAME, (event: MqttServerChangedEvent) => service.onServerChanged(event));
    events.on(MqttConnectionEvent.EVENT_NAME, ({ connected }: MqttConnectionEvent) => void told.push(connected));
  });

  afterEach(async () => {
    await service.onModuleDestroy();
    jest.restoreAllMocks();
  });

  const changed = async () => {
    events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const hosts = () => jest.mocked(mqtt.connect).mock.calls.map(([url]) => url);

  it('tells once when it is made and when it is lost', async () => {
    await service.connect(1);
    expect(service.isConnected(1)).toBe(true);
    connections[0].close();
    connections[0].close();
    expect(service.isConnected(1)).toBe(false);
    connections[0].open();
    expect(told).toEqual([true, false, true]);
  });

  it('goes on with the new settings and all subscriptions after an edit', async () => {
    await service.subscribe(1, 'devices/#', 1);
    expect(service.isSubscribed(1, 'devices/#')).toBe(true);
    await store.updateServer(1, { host: 'new' });
    await changed();
    expect(hosts()).toEqual(['mqtt://old:1883', 'mqtt://new:1883']);
    expect(connections[0].end).toHaveBeenCalledWith(true);
    expect(connections[1].subscribe).toHaveBeenCalledWith('devices/#', { qos: 1 }, expect.any(Function));
    expect(told).toEqual([true, false, true]);
  });

  it('opens no connection for an edit of a server nobody uses', async () => {
    await changed();
    expect(hosts()).toEqual([]);
  });

  it('ends with the server', async () => {
    await service.connect(1);
    await store.deleteServer(1);
    await changed();
    expect(connections).toHaveLength(1);
    expect(connections[0].end).toHaveBeenCalledWith(true);
    expect(told).toEqual([true, false]);
  });

  it('reconnects once when an edit is followed by a refresh', async () => {
    await service.connect(1);
    await service.refreshConnection(1);
    expect(connections).toHaveLength(2);
  });

  it('has the broker send a kept message again', async () => {
    await service.requestRetained(1, 'a');
    await service.subscribe(1, 'a', 1);
    await service.requestRetained(1, 'a');
    await service.requestRetained(1, 'b');
    expect(connections[0].subscribe.mock.calls.map(([topic]) => topic)).toEqual([
      'a',
      { a: { qos: 1 }, resubscribe: true },
    ]);
  });

  it('gives up after one attempt only when nobody wants it to go on', async () => {
    opens = false;
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    try {
      const attempt = expect(service.connect(1, false)).rejects.toThrow('Timeout connecting');
      await new Promise(setImmediate);
      await jest.advanceTimersByTimeAsync(10_000);
      await attempt;
      expect(connections[0].end).toHaveBeenCalledWith(true);
      expect(told).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('goes on when somebody who needs it joins an attempt that would give up', async () => {
    opens = false;
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    try {
      const test = expect(service.connect(1, false)).rejects.toThrow('Timeout connecting');
      await new Promise(setImmediate);
      const observation = expect(service.connect(1)).rejects.toThrow('Timeout connecting');
      const listening = service.subscribe(1, 'plug/state');
      await jest.advanceTimersByTimeAsync(10_000);
      await Promise.all([test, observation, listening]);
      expect(connections[0].end).not.toHaveBeenCalled();
      // The broker is back.
      connections[0].open();
      expect(told).toEqual([true]);
      expect(connections[0].subscribe).toHaveBeenCalledWith('plug/state', { qos: 0 }, expect.any(Function));
    } finally {
      jest.useRealTimers();
    }
  });

  it('forgets with the connection that somebody needed it', async () => {
    opens = false;
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    try {
      const observation = expect(service.connect(1)).rejects.toThrow('replaced');
      await new Promise(setImmediate);
      const server = store.servers.get(1) as MqttServerRecord;
      await store.deleteServer(1);
      events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
      await observation;
      store.servers.set(1, server);
      const test = expect(service.connect(1, false)).rejects.toThrow('Timeout connecting');
      await new Promise(setImmediate);
      await jest.advanceTimersByTimeAsync(10_000);
      await test;
      expect(connections).toHaveLength(2);
      expect(connections[1].end).toHaveBeenCalledWith(true);
    } finally {
      jest.useRealTimers();
    }
  });
});
