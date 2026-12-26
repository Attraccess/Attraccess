// What the topics and messages of an MQTT device say about a flow that moves, beyond keys and names.
import { MqttDeviceDefinitionSchema } from '@attraccess/application-models';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { mqttDescriptionOf } from '../../../devices/custom/model/mqtt-description';
import { convertNode } from './convert-node';
import { MatchesSchema, type Matches } from './matches';
import { mainWritten, writtenBy } from './mqtt-message';
import { device, name, part } from './replacement.test-fixture';

const at = 'zigbee2mqtt/Saw';
const state = (key: string, more: object = {}) => ({ key, name: key, source: { topic: at }, ...more });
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
    const lock = { type: 'boolean', onValue: 'LOCK', offValue: 'UNLOCK' };
    expect(read({ type: 'boolean', onValue: 'LOCK', offValue: 'UNLOCK' }, lock)).toHaveProperty('data');
    expect(read({ type: 'boolean', onValue: 'UNLOCK', offValue: 'LOCK' }, lock)).toMatchObject(DIFFERS);
    // Texts the MQTT device does not know say nothing either.
    expect(read({ type: 'boolean' }, lock)).toMatchObject(DIFFERS);
    expect(read({ type: 'boolean' }, { type: 'boolean', onValue: 'ON', offValue: 'OFF' })).toHaveProperty('data');
    // Nobody can compare what the other device does not say.
    expect(read({ type: 'boolean' }, { type: 'boolean' })).toHaveProperty('data');
  });

  it('needs the same kind of value', () => {
    expect(read({ type: 'number' }, { type: 'boolean' })).toMatchObject(DIFFERS);
  });

  it('is on another scale when the MQTT device multiplies it and no unit says what it is', () => {
    expect(read({ type: 'number', factor: 0.39 }, { type: 'number' })).toMatchObject(DIFFERS);
    expect(read({ type: 'number', factor: 1 }, { type: 'number' })).toHaveProperty('data');
    expect(read({ type: 'number', factor: 0.001, unit: 'kW' }, { type: 'number', unit: 'kW' })).toHaveProperty('data');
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
  const target = { states: [{ key: 'a', name: name('A'), type: 'number' as const }] };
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
  const written = (topic: string, payload: string) => writtenBy({ request: { topic, payload } } as never, at);

  it.each([
    [`${at}/set`, 'ON', [{ property: 'state', value: 'ON' }]],
    [`${at}/l2/set`, '{"state": "OFF"}', [{ property: 'state_l2', value: 'OFF' }]],
    [`${at}/set/state_l1`, 'on', [{ property: 'state_l1', value: 'on' }]],
    [`${at}/set/brightness`, '{{args.level}}', [{ property: 'brightness', value: '', argument: 'level' }]],
    [`${at}/set`, '{"mode": "{{ args.mode }}"}', [{ property: 'mode', value: '', argument: 'mode' }]],
    [`${at}/set`, '{"color": {"hex": "{{args.hex}}"}}', [{ property: 'color', value: '', argument: 'hex' }]],
    [`${at}/set`, 'something', null],
    [`${at}/get`, '{"state": ""}', null],
    ['zigbee2mqtt/Saw blade/set', 'ON', null],
  ])('%s %s', (topic, payload, expected) => {
    expect(written(topic, payload)).toEqual(expected);
  });

  it('is about the value somebody gives, and a light goes on with its brightness', () => {
    const all = written(`${at}/set`, '{"state": "ON", "brightness": {{args.level}}, "transition": 2}') ?? [];
    expect(mainWritten(all)).toMatchObject({ main: { property: 'brightness' }, others: [{ property: 'transition' }] });
  });
});
