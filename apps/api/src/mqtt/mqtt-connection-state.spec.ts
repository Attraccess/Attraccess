import type { MqttServerRecord } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as mqtt from 'mqtt';
import { EventEmitter } from 'node:events';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { mergeConnectionStates, type MqttConnectionState } from './mqtt-connection-state';
import {
  CLOSES_BEFORE_ERROR,
  CLOSING_ERROR_AFTER_MS,
  KEEPS_CLOSING_MESSAGE,
  MqttConnectionStateTracker,
} from './mqtt-connection-state-tracker';

jest.mock('mqtt', () => ({ connect: jest.fn() }));

class FakeConnection extends EventEmitter {
  connected = false;
  readonly end = jest.fn();
  readonly publish = jest.fn((...given: unknown[]) => (given.at(-1) as () => void)());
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

describe('MqttClientService connection state (ATT-530)', () => {
  let service: MqttClientService;
  let connection: FakeConnection;

  beforeEach(async () => {
    for (const level of ['log', 'error', 'debug', 'warn'] as const) {
      jest.spyOn(Logger.prototype, level).mockImplementation();
    }
    jest
      .mocked(mqtt.connect)
      .mockReset()
      .mockImplementation((() => {
        connection = new FakeConnection();
        return connection;
      }) as never);
    const store = new FakeMqttServerStore();
    await store.createServer({ name: 'Broker', host: 'b.invalid', port: 1883 } as MqttServerRecord);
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
    jest.restoreAllMocks();
  });

  /** Until the client of the next attempt exists. */
  const attempt = async (start: () => Promise<unknown>) => {
    const before = jest.mocked(mqtt.connect).mock.calls.length;
    const done = start().catch(() => undefined);
    while (jest.mocked(mqtt.connect).mock.calls.length === before)
      await new Promise((resolve) => setImmediate(resolve));
    return { done };
  };
  const hold = () => attempt(() => service.subscribe(1, 'devices/#', 0));

  it('is not in use while nothing subscribes, also when a publish opened a connection', async () => {
    expect(service.connectionState(1)).toEqual({ state: 'not_in_use', since: null, lastError: null });
    const publishing = await attempt(() => service.publish(1, 'a/b', 'x'));
    connection.open();
    await publishing.done;
    expect(service.connectionState(1).state).toBe('not_in_use');
    expect(service.connectionStatesInUse()).toEqual({});
  });

  it('goes connecting → connected and clears an error on connect', async () => {
    const pending = await hold();
    expect(service.connectionState(1)).toMatchObject({ state: 'connecting', lastError: null });
    connection.emit('error', new Error('connect ECONNREFUSED 10.0.0.5:1883'));
    expect(service.connectionState(1)).toMatchObject({
      state: 'error',
      lastError: 'connect ECONNREFUSED 10.0.0.5:1883',
    });
    connection.open();
    await pending.done;
    expect(service.connectionState(1)).toMatchObject({ state: 'connected', lastError: null });
    expect(service.connectionStatesInUse()[1].state).toBe('connected');
  });

  it('keeps an authentication refusal as the error, however the library reconnects after it', async () => {
    const pending = await hold();
    connection.emit('error', new Error('Connection refused: Not authorized'));
    connection.close();
    connection.emit('reconnect');
    expect(service.connectionState(1)).toMatchObject({
      state: 'error',
      lastError: 'Connection refused: Not authorized',
    });
    connection.open();
    await pending.done;
    expect(service.connectionState(1).state).toBe('connected');
  });

  it('keeps the time a state began while the message changes', async () => {
    await hold();
    connection.emit('error', new Error('first'));
    const first = service.connectionState(1).since;
    connection.emit('error', new Error('second'));
    expect(service.connectionState(1)).toMatchObject({ lastError: 'second', since: first });
  });

  it('falls back to connecting when a connected broker closes, without an error', async () => {
    const pending = await hold();
    connection.open();
    await pending.done;
    connection.close();
    expect(service.connectionState(1)).toMatchObject({ state: 'connecting', lastError: null });
  });

  it('stays connected through an error event that leaves the connection up', async () => {
    const pending = await hold();
    connection.open();
    await pending.done;
    connection.emit('error', new Error('Publish refused'));
    expect(service.connectionState(1)).toMatchObject({ state: 'connected', lastError: null });
  });

  it('does not bring back such an error when the connection later closes cleanly', async () => {
    const pending = await hold();
    connection.open();
    await pending.done;
    connection.emit('error', new Error('Publish refused'));
    connection.close();
    expect(service.connectionState(1)).toMatchObject({ state: 'connecting', lastError: null });
  });

  it('turns to an error when the broker keeps closing without accepting, and back on a connect', async () => {
    const pending = await hold();
    for (let close = 1; close < CLOSES_BEFORE_ERROR; close++) {
      connection.close();
      expect(service.connectionState(1)).toMatchObject({ state: 'connecting', lastError: null });
    }
    connection.close();
    expect(service.connectionState(1)).toMatchObject({ state: 'error', lastError: KEEPS_CLOSING_MESSAGE });
    connection.open();
    await pending.done;
    expect(service.connectionState(1)).toMatchObject({ state: 'connected', lastError: null });
    // The count starts over after a connect.
    connection.close();
    expect(service.connectionState(1).state).toBe('connecting');
  });

  it('ends a first attempt without any event in an error after the connect timeout', async () => {
    jest.useFakeTimers({ doNotFake: ['setImmediate', 'nextTick'] });
    try {
      await hold();
      expect(service.connectionState(1).state).toBe('connecting');
      jest.advanceTimersByTime(10_000);
      expect(service.connectionState(1)).toMatchObject({
        state: 'error',
        lastError: 'Timeout connecting to MQTT server Broker',
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('is not in use once the last subscription is gone', async () => {
    const pending = await hold();
    connection.open();
    await pending.done;
    expect(service.connectionStatesInUse()[1].state).toBe('connected');
    await service.unsubscribe(1, 'devices/#', 0);
    expect(service.connectionState(1)).toEqual({ state: 'not_in_use', since: null, lastError: null });
    expect(service.connectionStatesInUse()).toEqual({});
    expect(service.heldConnections()).toEqual([]);
  });

  it('starts over when the connection is dropped on purpose', async () => {
    const first = await hold();
    connection.emit('error', new Error('boom'));
    const refreshed = await attempt(() => service.refreshConnection(1));
    expect(service.connectionState(1)).toMatchObject({ state: 'connecting', lastError: null });
    connection.open();
    await refreshed.done;
    await first.done;
  });
});

describe('MqttConnectionStateTracker', () => {
  afterEach(() => jest.restoreAllMocks());

  it('counts as failing when closes go on for a while, even fewer than the count', () => {
    const tracker = new MqttConnectionStateTracker();
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    tracker.connecting(1);
    tracker.closed(1);
    expect(tracker.stateOf(1, true, false).state).toBe('connecting');
    now.mockReturnValue(1_000 + CLOSING_ERROR_AFTER_MS);
    tracker.closed(1);
    expect(tracker.stateOf(1, true, false)).toMatchObject({ state: 'error', lastError: KEEPS_CLOSING_MESSAGE });
  });

  it('keeps an error that came before the closes', () => {
    const tracker = new MqttConnectionStateTracker();
    tracker.error(1, 'Connection refused: Not authorized');
    for (let close = 0; close < CLOSES_BEFORE_ERROR + 1; close++) tracker.closed(1);
    expect(tracker.stateOf(1, true, false).lastError).toBe('Connection refused: Not authorized');
  });

  it('is not in use when nothing uses the connection, whatever it tracked', () => {
    const tracker = new MqttConnectionStateTracker();
    tracker.error(1, 'x');
    expect(tracker.stateOf(1, false, false)).toEqual({ state: 'not_in_use', since: null, lastError: null });
  });
});

describe('mergeConnectionStates', () => {
  const at = (state: MqttConnectionState['state'], lastError: string | null = null): MqttConnectionState => ({
    state,
    since: state === 'not_in_use' ? null : '2026-12-20T10:00:00.000Z',
    lastError,
  });

  it('lets the worst state win: error > connecting > connected > not in use', () => {
    expect(mergeConnectionStates([at('not_in_use'), at('connected')]).state).toBe('connected');
    expect(mergeConnectionStates([at('connected'), at('connecting')]).state).toBe('connecting');
    expect(mergeConnectionStates([at('connecting'), at('error', 'x'), at('connected')])).toMatchObject({
      state: 'error',
      lastError: 'x',
    });
  });

  it('is not in use without any answer', () => {
    expect(mergeConnectionStates([])).toEqual({ state: 'not_in_use', since: null, lastError: null });
  });
});
