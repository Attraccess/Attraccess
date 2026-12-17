import { routeNode, missingDeviceKind, type DeviceRoute } from './rewrite-nodes';
import { keeperOf, splitDefinition, type Json } from './split-definition';

const http = {
  id: 'web',
  kind: 'http',
  baseUrl: 'http://10.0.0.5',
  login: { type: 'bearer', token: 'v1.sealed' },
  headers: [],
};
const broker = (serverId: number, id = `mqtt_${serverId}`) => ({ id, kind: 'mqtt', serverId });
const httpState = (key: string) => ({
  key,
  name: key,
  type: 'number',
  source: { kind: 'http', connectionId: 'web', path: '/' },
});
const mqttState = (key: string, connectionId = 'mqtt_1') => ({
  key,
  name: key,
  type: 'number',
  source: { kind: 'mqtt', connectionId, topic: key },
});
const httpAction = (key: string) => ({
  key,
  name: key,
  request: { kind: 'http', connectionId: null, path: 'http://10.0.0.5/x' },
});
const mqttAction = (key: string, connectionId = 'mqtt_1') => ({
  key,
  name: key,
  request: { kind: 'mqtt', connectionId, topic: key, payload: '' },
});
const event = (key: string, connectionId = 'mqtt_1') => ({ key, name: key, connectionId, topic: key });
const online = (connectionId = 'mqtt_1') => ({ connectionId, topic: 'lwt', path: null, online: 'on', offline: 'off' });

const definition = (
  parts: Partial<Record<'connections' | 'states' | 'events' | 'actions' | 'availability', unknown>>,
): Json => ({
  type: 'plug',
  model: 'X',
  discoveryId: 'found',
  connections: [],
  availability: null,
  states: [],
  events: [],
  actions: [],
  ...parts,
});

const keys = (set: Set<string>) => [...set];

describe('splitDefinition', () => {
  it('leaves an HTTP device as one, secrets as they are stored', () => {
    const [unit, ...others] = splitDefinition(
      definition({ connections: [http], states: [httpState('a')], actions: [httpAction('go')] }),
    );
    expect(others).toEqual([]);
    expect(unit).toMatchObject({ kind: 'http', serverId: null, weight: 2 });
    expect(unit.definition.connections).toEqual([http]);
    expect(unit.definition.discoveryId).toBeNull();
  });

  it('leaves an MQTT device with one server as one', () => {
    const units = splitDefinition(
      definition({
        connections: [broker(1)],
        availability: online(),
        states: [mqttState('p')],
        events: [event('pressed')],
        actions: [mqttAction('on')],
      }),
    );
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ kind: 'mqtt', serverId: 1 });
    expect(units[0].definition).toMatchObject({ discoveryId: 'found', availability: online() });
  });

  it('cuts a mixed device in an HTTP and an MQTT one that keep what belongs to them', () => {
    const units = splitDefinition(
      definition({
        connections: [http, broker(1)],
        availability: online(),
        states: [httpState('temp'), mqttState('power')],
        events: [event('pressed')],
        actions: [httpAction('reset'), mqttAction('on')],
      }),
    );
    expect(units.map(({ kind }) => kind)).toEqual(['http', 'mqtt']);
    const [h, m] = units;
    expect(h.definition).toMatchObject({ connections: [http], availability: null, events: [], discoveryId: null });
    expect(keys(h.states)).toEqual(['temp']);
    expect(keys(h.actions)).toEqual(['reset']);
    expect(m.definition).toMatchObject({ connections: [broker(1)], availability: online() });
    expect([keys(m.states), keys(m.events), keys(m.actions)]).toEqual([['power'], ['pressed'], ['on']]);
  });

  it('lets an HTTP action without a connection go to the HTTP device', () => {
    const [h] = splitDefinition(
      definition({ connections: [broker(1)], states: [mqttState('p')], actions: [httpAction('x')] }),
    );
    expect([h.kind, keys(h.actions), h.definition.connections]).toEqual(['http', ['x'], []]);
  });

  it('gives the ID to the device with more states and actions, the HTTP one on a tie', () => {
    const mixed = (httpCount: number, mqttCount: number) =>
      splitDefinition(
        definition({
          connections: [http, broker(1)],
          states: [
            ...Array.from({ length: httpCount }, (_, i) => httpState(`h${i}`)),
            ...Array.from({ length: mqttCount }, (_, i) => mqttState(`m${i}`)),
          ],
        }),
      );
    expect(mixed(1, 1)[keeperOf(mixed(1, 1))].kind).toBe('http');
    expect(mixed(2, 1)[keeperOf(mixed(2, 1))].kind).toBe('http');
    expect(mixed(1, 2)[keeperOf(mixed(1, 2))].kind).toBe('mqtt');
  });

  it('splits an MQTT device by server and points everything at its one connection', () => {
    const units = splitDefinition(
      definition({
        connections: [broker(1), broker(2, 'other'), broker(1, 'again')],
        availability: online('other'),
        states: [mqttState('a'), mqttState('b', 'other'), mqttState('c', 'again')],
        actions: [mqttAction('x', 'again')],
      }),
    );
    expect(units.map(({ kind, serverId }) => [kind, serverId])).toEqual([
      ['mqtt', 1],
      ['mqtt', 2],
    ]);
    expect(units[0].definition.connections).toEqual([broker(1)]);
    expect(units[0].definition.states.map((state) => (state.source as Json).connectionId)).toEqual([
      'mqtt_1',
      'mqtt_1',
    ]);
    expect((units[0].definition.actions[0].request as Json).connectionId).toBe('mqtt_1');
    expect(units[1].definition.availability).toMatchObject({ connectionId: 'other' });
  });

  it('drops a connection that nothing uses on the other side, and decides an empty device by its connections', () => {
    expect(splitDefinition(definition({ connections: [http, broker(1)], states: [httpState('a')] }))).toHaveLength(1);
    const [empty] = splitDefinition(definition({ connections: [broker(1)] }));
    expect([empty.kind, empty.definition.connections]).toEqual(['mqtt', [broker(1)]]);
    expect(splitDefinition(definition({}))[0].kind).toBe('http');
  });
});

describe('routeNode', () => {
  const [h, m] = splitDefinition(
    definition({
      connections: [http, broker(1)],
      states: [httpState('temp'), mqttState('power'), mqttState('energy')],
      events: [event('pressed')],
      actions: [httpAction('reset'), mqttAction('on')],
    }),
  );
  const route: DeviceRoute = {
    original: 'old',
    keeper: 1,
    devices: [
      { id: 'http-id', kind: 'http', units: h },
      { id: 'old', kind: 'mqtt', units: m },
    ],
  };
  const to = (type: string, data: Json) => {
    const { provider, deviceId, unresolved } = routeNode(route, type, data);
    return [provider, deviceId, unresolved];
  };

  it('follows the key a node names', () => {
    expect(to('output.device.control', { action: 'reset' })).toEqual(['http', 'http-id', false]);
    expect(to('output.device.control', { action: 'on' })).toEqual(['mqtt', 'old', false]);
    expect(to('processing.device.read-state', { state: 'temp' })).toEqual(['http', 'http-id', false]);
    expect(to('input.device.state-changed', { state: 'energy' })).toEqual(['mqtt', 'old', false]);
    expect(to('input.device.event', { event: 'pressed' })).toEqual(['mqtt', 'old', false]);
    expect(to('processing.device.wait', { waitFor: 'event', event: 'pressed' })).toEqual(['mqtt', 'old', false]);
    expect(to('processing.device.wait', { state: 'temp' })).toEqual(['http', 'http-id', false]);
  });

  it('keeps what names nothing it can be told by with the device that kept the ID, and counts it', () => {
    expect(to('input.device.health-changed', {})).toEqual(['mqtt', 'old', true]);
    expect(to('output.device.control', { action: 'gone' })).toEqual(['mqtt', 'old', true]);
    expect(to('processing.device.read-state', {})).toEqual(['mqtt', 'old', true]);
  });

  it('does not count anything for a device that was not split', () => {
    const single: DeviceRoute = { original: 'x', keeper: 0, devices: [{ id: 'x', kind: 'http', units: h }] };
    expect(routeNode(single, 'input.device.health-changed', {})).toEqual({
      provider: 'http',
      deviceId: 'x',
      unresolved: false,
    });
  });

  it('gives a device that is gone the provider that fits the node', () => {
    expect(missingDeviceKind('input.device.event', { event: 'e' })).toBe('mqtt');
    expect(missingDeviceKind('output.device.control', { action: 'a' })).toBe('http');
  });
});
