// What the topics and messages of an MQTT device say about a flow that moves, beyond keys and names.
import { MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { mqttDescriptionOf } from '../../../devices/custom/model/mqtt-description';
import { convertNode } from './convert-node';
import { MatchesSchema, type Matches } from './matches';
import { fieldAt, writtenBy, type MqttOrigin } from './mqtt-message';
import { device, name, part } from './replacement.test-fixture';

const at = 'zigbee2mqtt/Saw';
const state = (key: string, more: object = {}) => ({ key, name: key, path: key, source: { topic: at }, ...more });
const move = (
  given: object,
  main: Parameters<typeof part>[1],
  type: string,
  data: object,
  matches?: Matches,
  more: Partial<DeviceDescription> = {},
) => {
  const definition = MqttDeviceDefinitionSchema.parse({ serverId: 1, ...given });
  const from = { provider: 'mqtt', deviceId: 'm1' };
  return convertNode(
    { type, data: { ...from, ...data } },
    {
      from: { device: from, description: mqttDescriptionOf({ id: 'm1', name: 'Saw', definition }), definition },
      to: {
        device: { provider: 'zigbee2mqtt', deviceId: '0x1' },
        description: device('0x1', [part('main', main)], { mqttAddress: { serverId: 1, topic: at }, ...more }),
      },
      parts: {},
      matches,
    },
  );
};
const DIFFERS = { conflict: { code: 'state_differs' } };

describe('a value that is called the same', () => {
  const read = (source: object, target: object) =>
    move(
      { states: [state('x', source)] },
      { states: [{ key: 'x', name: name('X'), ...target } as never] },
      'processing.device.read-state',
      { part: 'main', state: 'x' },
    );

  it('needs the same texts for on and off', () => {
    const lock = { type: 'boolean', mqtt: { property: 'x', onValue: 'LOCK', offValue: 'UNLOCK' } };
    expect(read({ type: 'boolean', onValue: 'LOCK', offValue: 'UNLOCK' }, lock)).toHaveProperty('data');
    expect(read({ type: 'boolean', onValue: 'UNLOCK', offValue: 'LOCK' }, lock)).toMatchObject(DIFFERS);
    // Texts the MQTT device does not know say nothing either.
    expect(read({ type: 'boolean' }, lock)).toMatchObject(DIFFERS);
    const plain = { type: 'boolean', mqtt: { property: 'x', onValue: 'ON', offValue: 'OFF' } };
    expect(read({ type: 'boolean' }, plain)).toHaveProperty('data');
    // Nobody can compare what the other device does not say.
    expect(read({ type: 'boolean' }, { type: 'boolean' })).toMatchObject(DIFFERS);
  });

  it('needs the same kind of value', () => {
    expect(read({ type: 'number' }, { type: 'boolean' })).toMatchObject(DIFFERS);
  });

  it('needs the same field on the same scale', () => {
    const mqtt = { property: 'x' };
    const number = { type: 'number' };
    expect(read({ ...number, factor: 1 }, { ...number, mqtt })).toHaveProperty('data');
    expect(read({ ...number, factor: 0.39 }, { ...number, mqtt })).toMatchObject(DIFFERS);
    expect(read({ ...number, factor: 0.39 }, { ...number, mqtt: { ...mqtt, factor: 100 / 254 } })).toHaveProperty(
      'data',
    );
    // Computed in another way: no factor is the same.
    expect(read(number, { ...number, mqtt: { ...mqtt, factor: null } })).toMatchObject(DIFFERS);
    expect(read({ ...number, path: 'y' }, { ...number, mqtt })).toMatchObject(DIFFERS);
    expect(read({ ...number, path: null, source: { topic: `${at}/x` } }, { ...number, mqtt })).toHaveProperty('data');
  });

  it('needs values that stop counting on both', () => {
    const target = { type: 'number', mqtt: { property: 'x' } };
    const source = { type: 'number', source: { topic: at, staleAfterMinutes: 5 } };
    const conflict = { conflict: { code: 'value_expires' } };
    expect(read(source, target)).toMatchObject(conflict);
    const states = [state('x', { type: 'number' })];
    const availability = { topic: `${at}/availability`, online: 'online', offline: 'offline' };
    const node = (type: string, sleeps: boolean) =>
      move(
        { states, availability },
        { states: [{ key: 'x', name: name('X'), ...target } as never] },
        type,
        { part: 'main', state: 'x' },
        undefined,
        { sleeps },
      );
    expect(node('processing.device.read-state', true)).toMatchObject(conflict);
    expect(node('processing.device.read-state', false)).toHaveProperty('data');
    // A step that starts on a change does not look at old values.
    expect(node('input.device.state-changed', true)).toHaveProperty('data');
  });
});

describe('a device under other topics', () => {
  // Such as the same device before it was renamed: only what is called the same can be compared.
  const old = 'zigbee2mqtt/Old name';
  const on = { key: 'on', name: name('On'), timeoutSeconds: 1, confirms: true };
  const action = (topic: string, payload: string) =>
    move(
      { actions: [{ key: 'go', name: 'Go', request: { topic, payload } }] },
      { actions: [{ ...on, mqtt: [{ property: 'state', value: 'ON' }] }] },
      'output.device.control',
      { parts: ['main'], action: 'go' },
      { actions: { go: { key: 'on' } } },
    );

  it('switches as a person says, but never to the opposite', () => {
    expect(action(`${old}/set`, '{"state": "ON"}')).toHaveProperty('data');
    expect(action('shop/lamp/power', 'something')).toHaveProperty('data');
    for (const [topic, payload] of [
      [`${old}/set`, '{"state": "OFF"}'],
      ['cmnd/lamp/POWER', 'OFF'],
      ['cmnd/lamp/POWER', 'TOGGLE'],
    ])
      expect(action(topic, payload)).toMatchObject({ conflict: { code: 'message_differs' } });
  });

  it('keeps to the channel and to everything a message in the same language sets', () => {
    const channel = (payload: string, topic = `${old}/set`) =>
      move(
        { actions: [{ key: 'go', name: 'Go', request: { topic, payload } }] },
        { actions: [{ ...on, mqtt: [{ property: 'state_l1', value: 'ON' }] }] },
        'output.device.control',
        { parts: ['main'], action: 'go' },
        { actions: { go: { key: 'on' } } },
      );
    const more = { conflict: { code: 'message_more' } };
    expect(channel('{"state_l1": "ON"}')).toHaveProperty('data');
    expect(channel('ON', `${old}/l1/set`)).toHaveProperty('data');
    // Here the device itself is called so.
    expect(channel('ON', 'zigbee2mqtt/2/set')).toHaveProperty('data');
    // One channel of the new device instead of the only one of the old device.
    expect(channel('ON')).toHaveProperty('data');
    expect(channel('{"state": "ON", "on_time": 300}')).toMatchObject(more);
    expect(channel('{"state_l1": "ON", "state_l2": "ON"}')).toMatchObject(more);
    expect(channel('{"state_l2": "ON"}')).toMatchObject(more);
    expect(channel('ON', `${old}/l2/set`)).toMatchObject(more);
    expect(channel('ON', `${old}/set/state_l2`)).toMatchObject(more);
  });

  it('knows a report from a press', () => {
    const press = (event: object, states: object[] = []) =>
      move(
        { states, events: [{ key: 'action', name: 'Press', topic: old, ...event }] },
        {
          states: [{ key: 'battery', name: name('Battery'), type: 'number', mqtt: { property: 'battery' } }],
          events: [{ key: 'action', name: name('Action') }],
        },
        'input.device.event',
        { part: 'main', event: 'action' },
      );
    const differs = { conflict: { code: 'event_differs' } };
    expect(press({ match: { path: 'battery', value: '5' } })).toMatchObject(differs);
    expect(press({ match: { path: 'click', value: 'x' } })).toHaveProperty('data');
    expect(press({}, [state('x', { type: 'number', source: { topic: old } })])).toMatchObject(differs);
    expect(press({ topic: 'shop/button' })).toHaveProperty('data');
  });

  it('believes a unit, except where the same field says otherwise', () => {
    const value = (path: string, factor: number | null) =>
      move(
        { states: [{ ...state('x', { type: 'number', unit: 'kW', factor, path }), source: { topic: old } }] },
        { states: [{ key: 'x', name: name('X'), type: 'number', unit: 'kW', mqtt: { property: 'x' } }] },
        'input.device.state-changed',
        { part: 'main', state: 'x' },
      );
    expect(value('watts', 0.001)).toHaveProperty('data');
    expect(value('x', 0.001)).toMatchObject(DIFFERS);
    expect(value('x', null)).toHaveProperty('data');
  });
});

describe('an event for one message', () => {
  const event = (matches?: Matches) =>
    move(
      { events: [{ key: 'action', name: 'Action', topic: at, match: { path: 'action', value: 'double' } }] },
      {
        events: [
          {
            key: 'action',
            name: name('Action'),
            filters: [
              {
                key: 'action',
                name: name('Kind'),
                type: 'choice',
                options: [{ value: 'double', name: name('double') }],
              },
            ],
          },
        ],
      },
      'input.device.event',
      { part: 'main', event: 'action' },
      matches,
    );

  it('never becomes one for every message', () => {
    const conflict = { conflict: { code: 'filter_missing' } };
    expect(event()).toMatchObject(conflict);
    expect(event({ events: { action: { key: 'action' } } })).toMatchObject(conflict);
    expect(event({ events: { action: { key: 'action', filters: { action: 'double' } } } })).toMatchObject({
      data: { event: 'action', filter_action: 'double' },
    });
  });
});

describe('a health a step waits for', () => {
  const health = (given: object, states: string[] | null, more: Partial<DeviceDescription> = {}) =>
    move(given, {}, 'input.device.health-changed', states ? { startWhen: 'becomes', states } : {}, undefined, more);
  const conflict = { conflict: { code: 'health_differs' } };
  const silent = { states: [state('x', { type: 'number', source: { topic: at, staleAfterMinutes: 5 } })] };
  const availability = { topic: `${at}/availability`, online: 'online', offline: 'offline' };

  it('must be one the other device can have', () => {
    expect(health(silent, ['stale'])).toMatchObject(conflict);
    expect(health(silent, null)).toMatchObject(conflict);
    expect(health(silent, ['unreachable'])).toHaveProperty('data');
    expect(health({ states: [state('x', { type: 'number' })] }, null)).toHaveProperty('data');
  });

  it('is asleep, not away, on a battery', () => {
    expect(health({ availability }, ['unreachable'], { sleeps: true })).toMatchObject(conflict);
    expect(health({ availability }, ['unreachable', 'sleeping'], { sleeps: true })).toHaveProperty('data');
    expect(health({ availability }, ['unreachable'])).toHaveProperty('data');
    // Without availability the MQTT device never was away either.
    expect(health({}, ['unreachable'], { sleeps: true })).toHaveProperty('data');
  });
});

describe('what a person matched', () => {
  const states = [state('a', { type: 'number' })];
  const mqtt = { property: 'a' };
  const target = { states: [{ key: 'a', name: name('A'), type: 'number' as const, mqtt }] };
  const node = { part: 'main', state: 'a' };

  it('can be nothing: then the flow stays although the keys are the same', () => {
    expect(move({ states }, target, 'processing.device.read-state', node)).toHaveProperty('data');
    expect(move({ states }, target, 'processing.device.read-state', node, { states: { a: null } })).toMatchObject({
      conflict: { code: 'not_matched' },
    });
  });

  it('must not give two settings the same name', () => {
    const match = { key: 'set', arguments: { a: 'x', b: 'x' } };
    expect(MatchesSchema.safeParse({ actions: { set: match } }).success).toBe(false);
    const number = (key: string) => ({ key, name: name(key), type: 'number' as const });
    const actions = [
      {
        key: 'set',
        name: 'Set',
        arguments: ['a', 'b'].map((key) => ({ ...number(key), name: key })),
        request: { topic: 'x' },
      },
    ];
    const other = [{ key: 'set', name: name('Set'), timeoutSeconds: 1, confirms: true, arguments: [number('b')] }];
    const control = { parts: ['main'], action: 'set', arg_a: 1, arg_b: 2 };
    const result = move({ actions }, { actions: other }, 'output.device.control', control, {
      actions: { set: { key: 'set', arguments: { a: 'b' } } },
    });
    expect(result).toMatchObject({ conflict: { code: 'argument_differs' } });
  });
});

describe('the message of an action', () => {
  const origin: MqttOrigin = { definition: {} as never, address: at, own: true, fields: new Set() };
  const written = (topic: string, payload: string) => writtenBy({ request: { topic, payload } } as never, origin);

  it.each([
    [`${at}/set`, 'ON', [{ property: 'state', value: 'ON' }]],
    [`${at}/set`, 'unlock', [{ property: 'state', value: 'unlock' }]],
    [`${at}/l2/set`, '{"state": "OFF"}', [{ property: 'state_l2', value: 'OFF' }]],
    [`${at}/set/state_l1`, 'on', [{ property: 'state_l1', value: 'on' }]],
    [`${at}/set/brightness`, '{{args.level}}', [{ property: 'brightness', argument: 'level' }]],
    [`${at}/set`, '{"mode": "{{ args.mode }}"}', [{ property: 'mode', argument: 'mode' }]],
    [`${at}/set`, '{"color": {"hex": "{{args.hex}}"}}', [{ property: 'color.hex', argument: 'hex' }]],
    [`${at}/set`, '{"level": {{args.level}}0}', null],
    [`${at}/set`, 'something', null],
    [`${at}/set`, '{}', null],
    [`${at}/get`, '{"state": ""}', null],
    [`${at}/a/b/set`, 'ON', null],
    ['zigbee2mqtt/Saw blade/set', 'ON', null],
  ])('%s %s', (topic, payload, expected) => {
    expect(written(topic, payload)).toEqual(expected);
  });

  it('is at the same fields as the values it reads', () => {
    expect(fieldAt(at, 'color.x', origin)).toBe('color.x');
    expect(fieldAt(at, '["power"]', origin)).toBe('power');
    expect(fieldAt(`${at}/color`, 'x', origin)).toBe('color.x');
    expect(fieldAt(at, null, origin)).toBeNull();
    expect(fieldAt(at, 'a..b', origin)).toBeNull();
    expect(fieldAt('elsewhere', 'power', origin)).toBeNull();
    expect(fieldAt('elsewhere/power', null, { ...origin, own: false })).toBe('power');
  });
});
