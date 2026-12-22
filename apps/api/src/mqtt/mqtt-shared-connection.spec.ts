import type { MqttServerRecord } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import * as mqtt from 'mqtt';
import { EventEmitter } from 'node:events';
import { FakeMqttServerStore } from './fake-mqtt-server.store';
import { MqttClientService } from './mqtt-client.service';
import { MqttConnectionEvent } from './mqtt-connection.event';
import { MqttMessageEvent } from './mqtt-message.event';
import { MqttServerChangedEvent } from './mqtt-server-changed.event';
import { RELOAD_RETRY_MS } from './server-reloads';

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
      {
        isEncrypted: (value: string) => !value.startsWith('plain:'),
        encrypt: (value: string) => `enc:${value}`,
        decrypt: (value: string) => value,
      } as never,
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
    // On a busy host that timer can fire before the connection above had its turn to open.
    await new Promise(setImmediate);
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

  describe('when the lookup fails after an edit', () => {
    let find: jest.SpyInstance;
    const down = new Error('database is down');

    beforeEach(() => {
      find = jest.spyOn(store, 'findServer');
    });
    afterEach(() => jest.useRealTimers());

    /** A subscribed connection, an edit, and timers from now on under control. */
    const edited = async ({ failures = 1, connected = true } = {}) => {
      await service.subscribe(1, 'devices/#', 1);
      if (!connected) connections[0].close();
      await store.updateServer(1, { host: 'new' });
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      for (let i = 0; i < failures; i++) find.mockRejectedValueOnce(down);
      await edit();
    };
    const edit = async () => {
      events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
      await settled();
    };
    const settled = async () => {
      for (let i = 0; i < 3; i++) await new Promise(setImmediate);
    };
    const retried = async () => {
      await jest.advanceTimersByTimeAsync(RELOAD_RETRY_MS);
      await settled();
    };
    /** The next lookup answers, or fails, only when told to. */
    const slowLookup = () => {
      let answer!: (server: MqttServerRecord | null) => void;
      let fail!: (error: Error) => void;
      find.mockReturnValueOnce(
        new Promise<MqttServerRecord | null>((resolve, reject) => {
          answer = resolve;
          fail = reject;
        }),
      );
      return { answer, fail };
    };
    const stored = () => ({ ...(store.servers.get(1) as MqttServerRecord) });
    const refreshTimesOut = async () => {
      opens = false;
      const refreshed = expect(service.refreshConnection(1)).rejects.toThrow('Timeout connecting');
      await settled();
      await jest.advanceTimersByTimeAsync(10_000);
      await refreshed;
    };
    const expectReplaced = () => {
      expect(hosts()).toEqual(['mqtt://old:1883', 'mqtt://new:1883']);
      expect(connections[0].end).toHaveBeenCalledWith(true);
      // Both have the same client id: together the broker would kick them off in turn.
      const [, connectedAt] = jest.mocked(mqtt.connect).mock.invocationCallOrder;
      expect(connections[0].end.mock.invocationCallOrder[0]).toBeLessThan(connectedAt);
      expect(connections[1].subscribe).toHaveBeenCalledWith('devices/#', { qos: 1 }, expect.any(Function));
      expect(jest.getTimerCount()).toBe(0);
    };

    it('reconnects by itself and subscribers get messages again', async () => {
      const received: MqttMessageEvent[] = [];
      events.on(MqttMessageEvent.EVENT_NAME, (event: MqttMessageEvent) => void received.push(event));
      await edited();
      await retried();
      expectReplaced();
      connections[1].emit('message', 'devices/a', Buffer.from('on'), {});
      expect(received).toEqual([expect.objectContaining({ serverId: 1, topic: 'devices/a' })]);
      expect(Logger.prototype.warn).toHaveBeenCalledWith(expect.stringContaining('retrying every 5 s'));
    });

    it('goes on until the lookup works, and warns once', async () => {
      await edited({ failures: 4 });
      for (let i = 0; i < 3; i++) await retried();
      expect(service.heldConnections()).toEqual([{ serverId: 1, connected: true }]);
      expect(connections[0].end).not.toHaveBeenCalled();
      expect(connections).toHaveLength(1);
      await retried();
      expectReplaced();
      expect(Logger.prototype.warn).toHaveBeenCalledTimes(1);
    });

    it.each([true, false])('keeps the old connection held meanwhile (connected: %s)', async (connected) => {
      await edited({ connected });
      expect(connections[0].end).not.toHaveBeenCalled();
      expect(service.heldConnections()).toEqual([{ serverId: 1, connected }]);
      expect(service.connectionState(1).state).not.toBe('not_in_use');
    });

    it('loads the password before dropping the old connection', async () => {
      await service.subscribe(1, 'devices/#', 1);
      await store.updateServer(1, { host: 'new', password: 'plain:secret' });
      const storing = jest.spyOn(store, 'storeEncryptedPassword').mockRejectedValueOnce(down);
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      await edit();
      expect(connections[0].end).not.toHaveBeenCalled();
      await retried();
      expect(storing).toHaveBeenCalledTimes(2);
      expect(jest.mocked(mqtt.connect).mock.calls[1][1]).toEqual(expect.objectContaining({ password: 'plain:secret' }));
      expectReplaced();
    });

    it('looks the server up once per replacement, so nothing can fail between drop and connect', async () => {
      await edited({ failures: 0 });
      find.mockClear();
      await edit();
      expect(connections).toHaveLength(3);
      expect(find).toHaveBeenCalledTimes(1);
    });

    it('ends the connection of a deleted server once the lookup answers', async () => {
      await service.subscribe(1, 'devices/#', 1);
      await store.deleteServer(1);
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      find.mockRejectedValueOnce(down);
      await edit();
      expect(connections[0].end).not.toHaveBeenCalled();
      await retried();
      expect(connections[0].end).toHaveBeenCalledWith(true);
      expect(connections).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('replaces the connection once, with the newest settings, after two edits', async () => {
      await edited();
      await store.updateServer(1, { host: 'newest' });
      find.mockRejectedValueOnce(down);
      await edit();
      await retried();
      await retried();
      expect(hosts()).toEqual(['mqtt://old:1883', 'mqtt://newest:1883']);
    });

    it('ignores what an older lookup answers late', async () => {
      await service.subscribe(1, 'devices/#', 1);
      const { answer } = slowLookup();
      await changed();
      await store.updateServer(1, { host: 'new' });
      await changed();
      answer({ ...stored(), host: 'stale' });
      await changed();
      expect(hosts()).toEqual(['mqtt://old:1883', 'mqtt://new:1883', 'mqtt://new:1883']);
    });

    it('replaces an attempt that is still looking up the old settings', async () => {
      const old = stored();
      const { answer } = slowLookup();
      const attempt = expect(service.connect(1)).rejects.toThrow('MQTT connection was replaced');
      await store.updateServer(1, { host: 'new' });
      await changed();
      answer(old);
      await attempt;
      expect(hosts()).toEqual(['mqtt://new:1883']);
    });

    it('does not replace what a refresh replaced', async () => {
      await edited();
      await service.refreshConnection(1);
      await retried();
      expectReplaced();
      // Nor what a later one leaves to the client's own reconnect loop.
      await refreshTimesOut();
      await jest.advanceTimersByTimeAsync(30_000);
      expect(connections).toHaveLength(3);
    });

    it('waits for a refresh that is still connecting', async () => {
      await edited();
      opens = false;
      const refreshed = service.refreshConnection(1);
      await settled();
      await retried();
      connections[1].open();
      await refreshed;
      await retried();
      expectReplaced();
    });

    it('goes on after a refresh failed', async () => {
      await edited();
      find.mockRejectedValueOnce(down);
      await expect(service.refreshConnection(1)).rejects.toThrow('database is down');
      expect(connections).toHaveLength(1);
      await retried();
      expectReplaced();
    });

    it('goes on after a refresh failed for a connection without subscriptions', async () => {
      await service.connect(1);
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      find.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
      await edit();
      await expect(service.refreshConnection(1)).rejects.toThrow('database is down');
      await retried();
      expect(connections).toHaveLength(2);
      expect(service.isConnected(1)).toBe(true);
    });

    it('goes on for an edit after a failed refresh of a connection without subscriptions', async () => {
      await service.connect(1);
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      find.mockRejectedValueOnce(down).mockRejectedValueOnce(down);
      await edit();
      await expect(service.refreshConnection(1)).rejects.toThrow('database is down');
      await edit();
      expect(connections).toHaveLength(2);
      expect(service.isConnected(1)).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('goes on for an edit during a refresh of a connection without subscriptions that then fails', async () => {
      await service.connect(1);
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      const { fail } = slowLookup();
      const refreshed = expect(service.refreshConnection(1)).rejects.toThrow('database is down');
      await settled();
      find.mockRejectedValueOnce(down);
      await edit();
      fail(down);
      await refreshed;
      await retried();
      expect(connections).toHaveLength(2);
      expect(service.isConnected(1)).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('waits for the last of two overlapping refreshes', async () => {
      await edited();
      opens = false;
      const overtaken = expect(service.refreshConnection(1)).rejects.toThrow('MQTT connection was replaced');
      await settled();
      const refreshed = service.refreshConnection(1);
      await overtaken;
      await settled();
      await retried();
      connections[2].open();
      await refreshed;
      await retried();
      expect(connections).toHaveLength(3);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('replaces a refresh that timed out once, and leaves later ones to their client', async () => {
      await edited();
      await refreshTimesOut();
      expect(connections).toHaveLength(2);
      await jest.advanceTimersByTimeAsync(30_000);
      expect(connections).toHaveLength(3);
      await refreshTimesOut();
      await jest.advanceTimersByTimeAsync(30_000);
      expect(connections).toHaveLength(4);
    });

    it('goes on for an edit made during a refresh that then succeeds with older settings', async () => {
      await edited();
      opens = false;
      const refreshed = service.refreshConnection(1);
      await settled();
      await store.updateServer(1, { host: 'newest' });
      find.mockRejectedValueOnce(down);
      await edit();
      opens = true;
      connections[1].open();
      await refreshed;
      await retried();
      expect(hosts()).toEqual(['mqtt://old:1883', 'mqtt://new:1883', 'mqtt://newest:1883']);
    });

    describe('and is still running', () => {
      const lookingUp = async () => {
        await edited({ failures: 0 });
        const lookup = slowLookup();
        const before = connections.length;
        const old = { ...stored(), host: 'stale' };
        await edit();
        return { ...lookup, before, old };
      };

      it('lets a refresh that succeeds meanwhile replace the connection', async () => {
        const { answer, before, old } = await lookingUp();
        opens = false;
        const refreshed = service.refreshConnection(1);
        await settled();
        answer(old);
        await settled();
        connections[before].open();
        await refreshed;
        await retried();
        expect(connections).toHaveLength(before + 1);
        expect(jest.getTimerCount()).toBe(0);
      });

      it('looks up again after a refresh that failed meanwhile', async () => {
        const { answer, before, old } = await lookingUp();
        find.mockRejectedValueOnce(down);
        await expect(service.refreshConnection(1)).rejects.toThrow('database is down');
        answer(old);
        await settled();
        expect(connections).toHaveLength(before);
        await retried();
        expect(hosts().slice(before)).toEqual(['mqtt://new:1883']);
        expect(jest.getTimerCount()).toBe(0);
      });

      it.each(['answers', 'fails'])('stops on shutdown, also when it %s later', async (how) => {
        const { answer, fail, before, old } = await lookingUp();
        await service.onModuleDestroy();
        if (how === 'answers') answer(old);
        else fail(down);
        await settled();
        find.mockRejectedValue(down);
        await edit();
        expect(jest.getTimerCount()).toBe(0);
        expect(connections).toHaveLength(before);
      });

      it('opens nothing when the last use ended meanwhile', async () => {
        opens = false;
        jest.useFakeTimers({ doNotFake: ['setImmediate'] });
        const attempt = expect(service.connect(1, false)).rejects.toThrow('Timeout connecting');
        await settled();
        const { answer } = slowLookup();
        await edit();
        await jest.advanceTimersByTimeAsync(10_000);
        await attempt;
        answer(stored());
        await settled();
        expect(connections).toHaveLength(1);
      });
    });

    it('leaves no timer behind on shutdown', async () => {
      await edited();
      await service.onModuleDestroy();
      expect(jest.getTimerCount()).toBe(0);
      await retried();
      expect(connections).toHaveLength(1);
    });

    it('stops when nothing uses the server any more', async () => {
      store.servers.clear();
      await store.createServer({ name: 'Second', host: 'old', port: 1883 });
      opens = false;
      jest.useFakeTimers({ doNotFake: ['setImmediate'] });
      const attempt = expect(service.connect(2, false)).rejects.toThrow('Timeout connecting');
      await settled();
      find.mockRejectedValue(down);
      events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(2));
      await jest.advanceTimersByTimeAsync(10_000);
      await attempt;
      await retried();
      const lookups = find.mock.calls.length;
      await retried();
      expect(find).toHaveBeenCalledTimes(lookups);
      expect(jest.getTimerCount()).toBe(0);
    });
  });

  it('leaves an unreachable broker to the one client and its reconnect loop', async () => {
    await service.subscribe(1, 'devices/#', 1);
    opens = false;
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    try {
      events.emit(MqttServerChangedEvent.EVENT_NAME, new MqttServerChangedEvent(1));
      for (let i = 0; i < 3; i++) await new Promise(setImmediate);
      await jest.advanceTimersByTimeAsync(60_000);
      expect(connections).toHaveLength(2);
      expect(connections[1].end).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
