import type { CustomDeviceDefinitionInput } from '@attraccess/application-models';
import type { DeviceHealth, DeviceObserver, DeviceStateReading } from '@attraccess/plugins-backend-sdk';
import { eventually, quiet } from '../../testing/device-flow-rig.test-fixture';
import { ACTOR, BROKER, CustomDeviceRig, FakeHttpDevice } from '../testing/custom-device-rig.test-fixture';
import { CustomDeviceObservation } from './custom-device-observation';
import { VERDICT_WITHIN_MS } from './mqtt-source';

const mqttState = (key: string, topic: string, more: object = {}) => ({
  key,
  name: key,
  type: 'number' as const,
  source: { kind: 'mqtt' as const, connectionId: 'broker', topic, ...more },
});
const httpState = (key: string, path: string, more: object = {}) => ({
  key,
  name: key,
  type: 'number' as const,
  path: key,
  source: { kind: 'http' as const, connectionId: 'web', path, pollSeconds: 5 },
  ...more,
});
const broker = { id: 'broker', kind: 'mqtt' as const, serverId: BROKER };

type Entry = { kind: string; [key: string]: unknown };

function listener() {
  const said: Entry[] = [];
  const values = (readings: readonly DeviceStateReading[]) =>
    Object.fromEntries(readings.map(({ state, reading }) => [state, reading.value ?? reading.reason]));
  const observer: DeviceObserver = {
    snapshot: (device, readings) =>
      said.push({ kind: 'snapshot', health: device.health.state, values: values(readings) }),
    settled: () => said.push({ kind: 'settled' }),
    readings: (changes, { live }) => said.push({ kind: 'readings', live, values: values(changes) }),
    health: ({ state, reason }: DeviceHealth) => said.push({ kind: 'health', state, reason }),
    event: ({ event, id, data }) => said.push({ kind: 'event', event, hasId: id !== undefined, data }),
    device: (device) => said.push({ kind: 'device', name: device?.name ?? null }),
    interrupted: (reason) => said.push({ kind: 'interrupted', reason }),
  };
  return { said, observer };
}

describe('CustomDeviceObservation', () => {
  let rig: CustomDeviceRig;
  let web: FakeHttpDevice;
  let said: Entry[];
  let observer: DeviceObserver;

  beforeEach(async () => {
    rig = new CustomDeviceRig();
    web = await new FakeHttpDevice().start();
    ({ said, observer } = listener());
  });

  afterEach(async () => {
    rig.stop();
    await web.stop();
  });

  const observe = async (
    definition: CustomDeviceDefinitionInput,
    focus: string[] | 'all' = 'all',
    /** The observation works with both kinds of source, whatever the checks of a kind allow. */
    unchecked = false,
  ) => {
    const id = await (unchecked ? rig.addUnchecked(definition) : rig.add(definition));
    const observation = rig.provider.observe(id, observer);
    observation.focus?.(focus === 'all' ? 'all' : focus.map((state) => ({ part: 'main', state })));
    return { id, observation };
  };
  const last = () => said[said.length - 1];
  const hears = (entry: Entry) => eventually(() => expect(said).toContainEqual(entry));

  describe('over MQTT', () => {
    it('starts without values, takes the kept ones as the baseline and tells what changes', async () => {
      rig.broker.send(BROKER, 'power', '10', true);
      await observe({ connections: [broker], states: [mqttState('power', 'power'), mqttState('energy', 'energy')] });
      await hears({ kind: 'readings', live: false, values: { power: 10 } });
      expect(said[0]).toEqual({
        kind: 'snapshot',
        health: 'unknown',
        values: { power: 'not_reported', energy: 'not_reported' },
      });
      expect(said[1]).toEqual({ kind: 'health', state: 'reachable', reason: null });
      rig.broker.send(BROKER, 'power', '12');
      expect(last()).toEqual({ kind: 'readings', live: true, values: { power: 12 } });
      // The first one that ever comes was not seen changing.
      rig.broker.send(BROKER, 'energy', '5');
      expect(last()).toEqual({ kind: 'readings', live: false, values: { energy: 5 } });
    });

    it('never turns a value that does not fit into a number', async () => {
      await observe({ connections: [broker], states: [mqttState('power', 'power')] });
      await eventually(() => expect(said).toHaveLength(1));
      rig.broker.send(BROKER, 'power', 'nan');
      expect(last()).toMatchObject({ kind: 'readings', values: { power: 'value_invalid' } });
      rig.broker.send(BROKER, 'power', '0');
      expect(last()).toMatchObject({ kind: 'readings', live: false, values: { power: 0 } });
    });

    it('takes values back when nothing came for too long, and tells the next one as a change', async () => {
      const id = await rig.add({
        connections: [broker],
        states: [mqttState('power', 'power', { staleAfterMinutes: 1 })],
      });
      const observation = new CustomDeviceObservation(id, observer, {
        find: (deviceId) => rig.devices.record(deviceId),
        topics: rig.topics,
        polls: rig.polls,
        decrypt: (value) => value,
        minuteMs: 30,
      });
      await eventually(() => expect(said).toHaveLength(1));
      rig.broker.send(BROKER, 'power', '10');
      await hears({ kind: 'health', state: 'stale', reason: 'stale' });
      expect(last()).toEqual({ kind: 'readings', live: false, values: { power: 'stale' } });
      rig.broker.send(BROKER, 'power', '11');
      expect(said.slice(-2)).toEqual([
        { kind: 'health', state: 'reachable', reason: null },
        { kind: 'readings', live: true, values: { power: 11 } },
      ]);
      observation.release();
    });

    it('follows the topic on which the device says whether it is online', async () => {
      rig.broker.send(BROKER, 'LWT', 'Online', true);
      rig.broker.send(BROKER, 'power', '10', true);
      await observe({
        connections: [broker],
        availability: { connectionId: 'broker', topic: 'LWT', online: 'Online', offline: 'Offline' },
        states: [mqttState('power', 'power')],
      });
      await hears({ kind: 'snapshot', health: 'reachable', values: { power: 'not_reported' } });
      await hears({ kind: 'readings', live: false, values: { power: 10 } });
      rig.broker.send(BROKER, 'LWT', 'something else', true);
      const before = said.length;
      expect(said).toHaveLength(before);

      rig.broker.send(BROKER, 'LWT', 'Offline', true);
      expect(said.slice(-2)).toEqual([
        { kind: 'health', state: 'unreachable', reason: 'device_offline' },
        { kind: 'interrupted', reason: 'device_offline' },
      ]);
      // Nothing new came, so what the broker keeps counts again.
      rig.broker.send(BROKER, 'LWT', 'Online', true);
      await hears({ kind: 'readings', live: false, values: { power: 10 } });
      await eventually(() => expect(last()).toEqual({ kind: 'readings', live: false, values: { power: 10 } }));
      rig.broker.send(BROKER, 'power', '11', true);
      expect(last()).toEqual({ kind: 'readings', live: true, values: { power: 11 } });
    });

    it('says so when a device never tells whether it is online', async () => {
      await observe({
        connections: [broker],
        availability: { connectionId: 'broker', topic: 'LWT', online: 'Online', offline: 'Offline' },
        states: [mqttState('power', 'power')],
      });
      await quiet();
      rig.broker.send(BROKER, 'power', '10');
      expect(said).toEqual([]);
      await eventually(() => expect(last()).toEqual({ kind: 'interrupted', reason: 'availability_unknown' }), 5_000);
      expect(VERDICT_WITHIN_MS).toBeLessThan(5_000);
      rig.broker.send(BROKER, 'LWT', 'Online');
      expect(last()).toEqual({ kind: 'snapshot', health: 'reachable', values: { power: 10 } });
    });

    it('is interrupted while the broker is away, and takes what it keeps as the new baseline', async () => {
      await observe({ connections: [broker], states: [mqttState('power', 'power')] });
      await eventually(() => expect(said).toHaveLength(1));
      rig.broker.send(BROKER, 'power', '10', true);
      rig.broker.disconnect(BROKER);
      expect(said.slice(-2)).toEqual([
        { kind: 'health', state: 'unreachable', reason: 'broker_disconnected' },
        { kind: 'interrupted', reason: 'broker_disconnected' },
      ]);
      rig.broker.send(BROKER, 'power', '99', true);
      rig.broker.reconnect(BROKER);
      expect(last()).toMatchObject({ kind: 'snapshot', values: { power: 'not_reported' } });
      await eventually(() => expect(last()).toEqual({ kind: 'readings', live: false, values: { power: 99 } }));
    });

    it('tells events of matching topics and values, and kept messages only where they count', async () => {
      rig.broker.send(BROKER, 'door/a', { action: 'open' }, true);
      const event = { key: 'any', name: 'Any', connectionId: 'broker', topic: 'door/+' };
      const { observation } = await observe({
        connections: [broker],
        events: [
          event,
          { ...event, key: 'kept', includeRetained: true },
          { ...event, key: 'open', topic: 'door/#', match: { path: 'action', value: 'open' } },
        ],
      });
      const kept = { topic: 'door/a', payload: { action: 'open' } };
      await hears({ kind: 'event', event: 'kept', hasId: true, data: kept });
      expect(said.filter(({ kind }) => kind === 'event')).toHaveLength(1);
      expect(observation.kept?.()).toMatchObject([{ event: 'kept', data: kept }]);

      rig.broker.send(BROKER, 'door/b', 'plain text');
      rig.broker.send(BROKER, 'door/c/d', { action: 'open' });
      expect(said.filter(({ kind }) => kind === 'event').slice(1)).toEqual([
        { kind: 'event', event: 'any', hasId: false, data: { topic: 'door/b', payload: 'plain text' } },
        { kind: 'event', event: 'kept', hasId: false, data: { topic: 'door/b', payload: 'plain text' } },
        { kind: 'event', event: 'open', hasId: false, data: { topic: 'door/c/d', payload: { action: 'open' } } },
      ]);
    });
  });

  describe('over HTTP', () => {
    it('asks only for states somebody looks at, once per request', async () => {
      web.answer = ({ url }, response) => response.end(url === '/a' ? '{"one":1,"two":2}' : '{"three":3}');
      const { observation } = await observe(
        {
          connections: [{ id: 'web', kind: 'http', baseUrl: web.url }],
          states: [httpState('one', '/a'), httpState('two', '/a'), httpState('three', '/b')],
        },
        [],
      );
      await eventually(() => expect(said[0]).toMatchObject({ kind: 'snapshot', health: 'unknown' }));
      await quiet();
      expect(web.requests).toEqual([]);

      observation.focus?.(['one', 'two'].map((state) => ({ part: 'main', state })));
      await hears({ kind: 'readings', live: false, values: { one: 1, two: 2 } });
      expect(rig.polls.running).toBe(1);
      expect(web.requests.every(({ url }) => url === '/a')).toBe(true);

      observation.focus?.([]);
      expect(rig.polls.running).toBe(0);
      // Nobody follows them any more, so what they were is only the last known value.
      expect(last()).toEqual({ kind: 'readings', live: false, values: { one: 'not_reported', two: 'not_reported' } });
      await quiet();
      const asked = web.requests.length;
      await quiet(60);
      expect(web.requests).toHaveLength(asked);
    });

    it('gives a state that joins a request the last answer as its baseline', async () => {
      web.answer = (_request, response) => response.end('{"one":1,"two":2}');
      const states = [httpState('one', '/a'), httpState('two', '/a')].map(({ source, ...state }) => ({
        ...state,
        source: { ...source, pollSeconds: 86_400 },
      }));
      const id = await rig.add({ connections: [{ id: 'web', kind: 'http', baseUrl: web.url }], states });
      const times: Record<string, string | null> = {};
      const { readings, snapshot } = observer;
      const keep = (changes: readonly DeviceStateReading[]) => {
        for (const { state, reading } of changes) times[state] = reading.observedAt;
      };
      observer.readings = (changes, options) => {
        keep(changes);
        readings(changes, options);
      };
      observer.snapshot = (device, changes, options) => {
        keep(changes);
        snapshot(device, changes, options);
      };
      const { focus } = rig.provider.observe(id, observer);
      const look = (...keys: string[]) => focus?.(keys.map((state) => ({ part: 'main', state })));
      look('one');
      await hears({ kind: 'snapshot', health: 'reachable', values: { one: 1, two: 'not_reported' } });
      await quiet();
      look('one', 'two');
      expect(last()).toEqual({ kind: 'readings', live: false, values: { two: 2 } });
      expect(times.two).toBe(times.one);
      expect(web.requests).toHaveLength(1);
    });

    it('gives a state that joins a failing request the reason', async () => {
      web.answer = (_request, response) => response.writeHead(500).end();
      const { observation } = await observe(
        {
          connections: [{ id: 'web', kind: 'http', baseUrl: web.url }],
          states: [httpState('one', '/a'), httpState('two', '/a')],
        },
        ['one'],
      );
      await hears({ kind: 'snapshot', health: 'faulted', values: { one: 'HTTP 500', two: 'not_reported' } });
      observation.focus?.('all');
      expect(last()).toEqual({ kind: 'readings', live: false, values: { two: 'HTTP 500' } });
    });

    it('asks each server once at its shortest interval while only the health is looked at', async () => {
      web.answer = (_request, response) => response.end('{"one":1,"two":2,"three":3}');
      const seldom = { connectionId: 'web', kind: 'http' as const, pollSeconds: 600 };
      const own = { ...httpState('four', ''), path: 'one' };
      const { observation } = await observe(
        {
          connections: [
            { id: 'web', kind: 'http', baseUrl: web.url },
            { id: 'other', kind: 'http', baseUrl: `${web.url}/other` },
          ],
          states: [
            httpState('one', '/a', { source: { ...seldom, path: '/a' } }),
            httpState('two', '/b'),
            httpState('three', '/c', { source: { ...seldom, connectionId: 'other', path: '/c' } }),
            { ...own, source: { ...own.source, connectionId: null as never, path: `${web.url}/own` } },
          ],
        },
        [],
      );
      await eventually(() => expect(said[0]).toMatchObject({ kind: 'snapshot', health: 'unknown' }));
      observation.focus?.([], { health: true });
      await hears({ kind: 'health', state: 'reachable', reason: null });
      await quiet();
      expect([...new Set(web.requests.map(({ url }) => url))].sort()).toEqual(['/b', '/other/c', '/own']);
      // Nobody looks at the values.
      expect(said.some(({ kind }) => kind === 'readings')).toBe(false);

      observation.focus?.([{ part: 'main', state: 'one' }], { health: true });
      await hears({ kind: 'readings', live: false, values: { one: 1 } });
      expect(rig.polls.running).toBe(3);
      observation.focus?.([], { health: false });
      expect(rig.polls.running).toBe(0);
      expect(last()).toMatchObject({ kind: 'readings', values: { one: 'not_reported' } });
    });

    it('shares the same request of two devices', async () => {
      web.answer = (_request, response) => response.end('{"one":1}');
      const definition = {
        connections: [{ id: 'web', kind: 'http' as const, baseUrl: web.url }],
        states: [httpState('one', '/a')],
      };
      await observe(definition);
      await observe(definition);
      await eventually(() => expect(said.filter(({ kind }) => kind === 'snapshot')).toHaveLength(2));
      expect(rig.polls.running).toBe(1);
    });

    it('is heard but faulted while the device answers with an error', async () => {
      let status = 500;
      web.answer = (_request, response) => response.writeHead(status).end('{"one":1}');
      await observe({
        connections: [{ id: 'web', kind: 'http', baseUrl: web.url }],
        states: [httpState('one', '/a')],
      });
      await hears({ kind: 'snapshot', health: 'faulted', values: { one: 'HTTP 500' } });
      status = 200;
      await hears({ kind: 'health', state: 'reachable', reason: null });
      expect(said).toContainEqual({ kind: 'readings', live: false, values: { one: 1 } });
    });

    it('says why a login could not be used, without asking', async () => {
      const id = await rig.add({
        connections: [
          { id: 'web', kind: 'http', baseUrl: web.url, login: { type: 'basic', username: 'me', password: 'secret' } },
        ],
        states: [httpState('one', '/a')],
      });
      const stored = rig.store.devices.get(id);
      Object.assign(stored?.definition.connections[0] ?? {}, {
        login: { type: 'basic', username: 'me', password: 'v1.broken' },
      });
      rig.provider.observe(id, observer).focus?.('all');
      await hears({ kind: 'interrupted', reason: 'secret_unreadable' });
      expect(web.requests).toEqual([]);
    });
  });

  it('stays heard while one of its connections works, and knows nothing about one that only acts', async () => {
    await web.stop();
    await observe(
      {
        connections: [broker, { id: 'web', kind: 'http', baseUrl: web.url }],
        states: [mqttState('power', 'power'), httpState('one', '/a')],
      },
      'all',
      true,
    );
    await hears({ kind: 'readings', live: false, values: { one: 'connection_refused' } });
    expect(said[0]).toMatchObject({ kind: 'snapshot' });
    expect(said.some(({ kind }) => kind === 'interrupted')).toBe(false);
    rig.broker.disconnect(BROKER);
    expect(last()).toMatchObject({ kind: 'interrupted' });
  });

  it('has an unknown health when it can only be told what to do over HTTP', async () => {
    await observe({
      actions: [{ key: 'go', name: 'Go', request: { kind: 'http', connectionId: null, path: 'http://10.0.0.1/go' } }],
    });
    await eventually(() => expect(said).toEqual([{ kind: 'snapshot', health: 'unknown', values: {} }]));
  });

  it('takes an edit and a deletion at once', async () => {
    rig.broker.send(BROKER, 'power', '10', true);
    const { id } = await observe({ connections: [broker], states: [mqttState('power', 'power')] });
    await hears({ kind: 'readings', live: false, values: { power: 10 } });
    said.length = 0;
    const states = [mqttState('power', 'power'), mqttState('other', 'other')];
    await rig.devices.update('mqtt', id, { name: 'New', definition: { connections: [broker], states } }, ACTOR);
    // The topic they share was never given up, so its value stays known.
    await eventually(() => expect(said[0]).toMatchObject({ values: { power: 10, other: 'not_reported' } }));
    expect(rig.broker.filters(BROKER)).toEqual(['power', 'other']);

    await rig.devices.remove(id, ACTOR);
    await eventually(() => expect(last()).toEqual({ kind: 'device', name: null }));
    expect(rig.broker.filters(BROKER)).toEqual([]);
  });

  it('tries again when the device cannot be opened, and leaves nothing open', async () => {
    jest.useFakeTimers();
    try {
      const id = await rig.add({ connections: [broker], states: [mqttState('power', 'power')] });
      const listen = jest.spyOn(rig.topics, 'listen').mockImplementationOnce(() => {
        throw new Error('broken');
      });
      const observation = rig.provider.observe(id, observer);
      await jest.advanceTimersByTimeAsync(1);
      expect(said).toEqual([{ kind: 'interrupted', reason: 'provider_unavailable' }]);
      await jest.advanceTimersByTimeAsync(10_000);
      expect(listen).toHaveBeenCalledTimes(2);
      expect(last()).toMatchObject({ kind: 'snapshot' });
      observation.release();
      await jest.advanceTimersByTimeAsync(1);
      expect(rig.broker.filters(BROKER)).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  it('says that nobody knows while the database does not answer, and tries again', async () => {
    jest.useFakeTimers();
    try {
      const find = jest.spyOn(rig.store, 'find').mockRejectedValueOnce(new Error('down'));
      rig.provider.observe('5f0f1d0e-6f0b-4a53-9a53-0a1b2c3d4e5f', observer);
      await jest.advanceTimersByTimeAsync(1);
      expect(said).toEqual([{ kind: 'interrupted', reason: 'provider_unavailable' }]);
      await jest.advanceTimersByTimeAsync(10_000);
      expect(find).toHaveBeenCalledTimes(2);
      expect(last()).toEqual({ kind: 'device', name: null });
    } finally {
      jest.useRealTimers();
    }
  });
});
