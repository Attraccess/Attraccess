import { MqttDeviceDefinitionSchema, type MqttDeviceDefinition } from '@attraccess/application-models';
import { DeviceLookupService } from '../../../devices/directory/device-lookup.service';
import { DeviceProviderRegistry } from '../../../devices/provider-registry.service';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { mqttDescriptionOf } from '../../../devices/custom/model/mqtt-description';
import { convertNode, type Replacement } from './convert-node';
import { DeviceReplacementService } from './device-replacement.service';
import { laterStepConflicts } from './later-steps';
import type { KeyMatch, Matches } from './matches';
import { deviceFinder } from './mqtt-address';
import { MqttReplacementService } from './mqtt-replacement.service';
import { device, name, part } from './replacement.test-fixture';
import { suggestion } from './suggest-matches';

const at = 'zigbee2mqtt/Saw plug';
const request = (topic: string, payload: string) => ({ topic, payload });
const read = (path: string) => ({ path, source: { topic: at } });
const definitionOf = (more: object = {}): MqttDeviceDefinition =>
  MqttDeviceDefinitionSchema.parse({
    serverId: 1,
    states: [
      { key: 'relay', name: 'Relay', type: 'boolean', ...read('state') },
      { key: 'watts', name: 'Watts', type: 'number', unit: 'W', ...read('power') },
      { key: 'used', name: 'Used', type: 'number', cumulative: true, ...read('energy') },
    ],
    events: [{ key: 'twice', name: 'Twice', topic: at, match: { path: 'action', value: 'double' } }],
    actions: [
      { key: 'start', name: 'Start', request: request(`${at}/set`, '{"state": "ON"}') },
      { key: 'stop', name: 'Stop', request: request(`${at}/set`, 'OFF') },
      {
        key: 'dim',
        name: 'Dim',
        arguments: [{ key: 'level', name: 'Level', type: 'number', min: 1, max: 100, unit: '%' }],
        request: request(`${at}/set`, '{"brightness": {{args.level}}}'),
      },
    ],
    ...more,
  });

const sets = (property: string, value: string) => ({ mqtt: [{ property, value }] });
const confirmed = (key: string, label: string, more: object = {}) => ({
  key,
  name: name(label),
  timeoutSeconds: 10,
  confirms: true,
  ...more,
});
const zigbee = device(
  '0x1',
  [
    part('main', {
      states: [
        { key: 'on', name: name('State'), type: 'boolean', mqtt: { property: 'state' } },
        { key: 'power', name: name('Power'), type: 'number', unit: 'W', mqtt: { property: 'power' } },
        {
          ...{ key: 'energy', name: name('Energy'), type: 'number', unit: 'kWh', cumulative: true },
          mqtt: { property: 'energy' },
        },
      ],
      events: [
        {
          key: 'action',
          name: name('Action'),
          filters: [
            { key: 'action', name: name('Kind'), type: 'choice', options: [{ value: 'double', name: name('double') }] },
          ],
        },
      ],
      actions: [
        confirmed('on', 'Turn on', sets('state', 'ON')),
        confirmed('off', 'Turn off', sets('state', 'OFF')),
        confirmed('brightness', 'Set: Brightness', {
          mqtt: [{ property: 'brightness', argument: 'brightness' }],
          arguments: [{ key: 'brightness', name: name('Brightness'), type: 'number', min: 1, max: 100, unit: '%' }],
        }),
      ],
    }),
  ],
  { mqttAddress: { serverId: 1, topic: at } },
);

const definition = definitionOf();
const plug = mqttDescriptionOf({ id: 'm1', name: 'Saw plug', definition });
const from = { description: plug, definition };
const suggest = (kind: keyof Matches, key: string) => suggestion(kind, key, from, zigbee).match;

describe('which MQTT device is probably which other device', () => {
  type Offered = { address: { serverId: number; topic: string } };
  const offered = (topic: string, serverId = 1): Offered => ({ address: { serverId, topic } });
  const deviceAt = (given: MqttDeviceDefinition, devices: Offered[]) => deviceFinder(devices)(given);

  it('is the one on the same server whose topic the device uses', () => {
    const near = offered(at);
    expect(deviceAt(definition, [offered('zigbee2mqtt/Saw'), near])).toEqual({ device: near, topic: at });
    expect(deviceAt(definition, [offered(at, 2)])).toBeNull();
    // The beginning of a name is another name.
    expect(deviceAt(definition, [offered('zigbee2mqtt/Saw')])).toBeNull();
  });

  it('is found by values, events or actions alone', () => {
    const near = offered(at);
    const none = { states: [], events: [], actions: [] };
    for (const kind of ['states', 'events', 'actions'] as const) {
      expect(deviceAt(definitionOf({ ...none, [kind]: definition[kind] }), [near])?.device).toBe(near);
    }
    expect(deviceAt(definitionOf(none), [near])).toBeNull();
  });

  it('is not guessed when the topics belong to several devices', () => {
    const both = definitionOf({
      availability: { topic: 'zigbee2mqtt/Lamp/availability', online: 'online', offline: 'offline' },
    });
    expect(deviceAt(both, [offered(at), offered('zigbee2mqtt/Lamp')])).toBeNull();
  });

  it('counts a topic for the longest of nested names', () => {
    const inner = offered(at);
    expect(deviceAt(definition, [offered('zigbee2mqtt'), inner])?.device).toBe(inner);
  });
});

describe('what is probably the same on both', () => {
  it('reads it from where the MQTT device reads and writes', () => {
    expect(suggest('states', 'relay')).toEqual({ part: 'main', key: 'on' });
    expect(suggest('states', 'watts')).toEqual({ part: 'main', key: 'power' });
    expect(suggest('actions', 'start')).toEqual({ part: 'main', key: 'on' });
    expect(suggest('actions', 'stop')).toEqual({ part: 'main', key: 'off' });
    expect(suggest('actions', 'dim')).toEqual({ part: 'main', key: 'brightness', arguments: { level: 'brightness' } });
    expect(suggest('events', 'twice')).toEqual({ part: 'main', key: 'action', filters: { action: 'double' } });
  });

  it('finds the channel of a switch with several', () => {
    const two = definitionOf({
      actions: [{ key: 'left', name: 'Left', request: request(`${at}/l2/set`, 'ON') }],
    });
    const channel = (key: string) => part(key, { actions: [confirmed('on', 'Turn on', sets(`state_${key}`, 'ON'))] });
    const channels = { ...zigbee, parts: [channel('l1'), channel('l2')] };
    const description = mqttDescriptionOf({ id: 'm1', name: 'Switch', definition: two });
    const found = suggestion('actions', 'left', { description, definition: two }, channels);
    expect(found.match).toEqual({ part: 'l2', key: 'on' });
  });
});

describe('a flow node that moves from an MQTT device', () => {
  const ref = { provider: 'mqtt', deviceId: 'm1' };
  const replacement = (matches?: Matches): Replacement => ({
    from: { device: ref, description: plug },
    to: { device: { provider: 'zigbee2mqtt', deviceId: '0x1' }, description: zigbee },
    parts: {},
    matches,
  });
  const convert = (type: string, data: object, matches?: Matches) =>
    convertNode({ type, data: { ...ref, ...data } }, replacement(matches));
  const matched = (kind: keyof Matches, key: string): Matches => ({
    [kind]: { [key]: suggest(kind, key) as KeyMatch },
  });

  it('stays without a match for what is called differently', () => {
    const node = { part: 'main', state: 'watts' };
    expect(convert('processing.device.read-state', node)).toMatchObject({ conflict: { code: 'missing' } });
    expect(convert('processing.device.read-state', node, matched('states', 'watts'))).toMatchObject({
      data: { provider: 'zigbee2mqtt', state: 'power', part: 'main' },
    });
  });

  it('renames an action and its settings, and turns a message into a filtered event', () => {
    const control = { parts: ['main'], action: 'dim', arg_level: 80 };
    const result = convert('output.device.control', control, matched('actions', 'dim'));
    expect(result).toMatchObject({ data: { action: 'brightness', arg_brightness: 80 } });
    expect(result).not.toHaveProperty('data.arg_level');
    expect(convert('input.device.event', { part: 'main', event: 'twice' }, matched('events', 'twice'))).toMatchObject({
      data: { event: 'action', filter_action: 'double' },
    });
  });

  it('drops the ignored connection loss only when a person says so', () => {
    const health = { ignoreConnectionLoss: true };
    expect(convert('input.device.health-changed', health)).toMatchObject({ conflict: { code: 'connection_loss' } });
    const result = convertNode(
      { type: 'input.device.health-changed', data: { ...ref, ...health } },
      { ...replacement(), dropIgnoreConnectionLoss: true },
    );
    expect(result).toMatchObject({ data: { provider: 'zigbee2mqtt' } });
    expect(result).not.toHaveProperty('data.ignoreConnectionLoss');
  });

  it('keeps what means something else although a person matched it', () => {
    const matches: Matches = { states: { used: { key: 'energy' }, watts: { key: 'on' } } };
    const read = (state: string) => convert('processing.device.read-state', { part: 'main', state }, matches);
    // No unit on the MQTT device, kWh on the other one.
    expect(read('used')).toMatchObject({ conflict: { code: 'unit_differs' } });
    expect(read('watts')).toMatchObject({ conflict: { code: 'state_differs' } });
  });
});

describe('the MQTT devices that look like another device', () => {
  const admin = { userId: 1 } as never;
  const rig = () => {
    const registry = new DeviceProviderRegistry();
    const offered = { ...zigbee, name: 'Saw plug', mqttAddress: { serverId: 1, topic: at } };
    registry.register('zigbee2mqtt', new FakeDeviceProvider(offered)).setReady(true);
    const kept = new Map<string, string>();
    const records = [
      { id: 'm1', name: 'Old plug', definition },
      { id: 'm2', name: 'Elsewhere', definition: definitionOf({ serverId: 2 }) },
    ];
    const mqttDevices = {
      records: async () => records,
      keptBeside: async () => kept,
      setKeptBeside: async (id: string, other: string, actor: unknown) => {
        expect(actor).toBe(admin);
        kept.set(id, other);
      },
    };
    const flow = { id: 7 };
    const nodes = [
      { data: { deviceId: 'm1' }, flow },
      { data: { deviceId: 'm1' }, flow },
      { data: { deviceId: 'm9' }, flow: { id: 8 } },
    ];
    return new MqttReplacementService(
      new DeviceLookupService(registry),
      mqttDevices as never,
      {
        findDeviceNodes: async () => nodes,
      } as never,
    );
  };

  it('lists them with how many flows use them, and remembers that both shall stay', async () => {
    const service = rig();
    const target = { provider: 'zigbee2mqtt', deviceId: '0x1' };
    expect(await service.list()).toMatchObject([
      { id: 'm1', name: 'Old plug', target, topic: at, flows: 1, keptBoth: false },
    ]);
    await service.keepBoth('m1', target, admin);
    expect(await service.list()).toMatchObject([{ id: 'm1', keptBoth: true }]);
    // Kept beside another one than it now looks like: that is a new question.
    await service.keepBoth('m1', { provider: 'zigbee2mqtt', deviceId: '0x2' }, admin);
    expect(await service.list()).toMatchObject([{ keptBoth: false }]);
  });
});

describe('replacing an MQTT device in flows', () => {
  const ref = { provider: 'mqtt', deviceId: 'm1' };
  const to = { provider: 'zigbee2mqtt', deviceId: '0x1' };
  const flow = {
    id: 7,
    name: 'Saw',
    enabled: true,
    stopped: false,
    scope: 'global' as const,
    resourceId: null,
    resourceName: null,
  };
  const trigger = {
    id: 'a',
    type: 'input.device.event',
    position: { x: 0, y: 0 },
    data: { ...ref, part: 'main', event: 'twice', label: 'press' },
  };
  const rigOf = (other: object[] = [], first: object = trigger) => {
    const registry = new DeviceProviderRegistry();
    registry.register('mqtt', new FakeDeviceProvider(plug)).setReady(true);
    registry.register('zigbee2mqtt', new FakeDeviceProvider(zigbee)).setReady(true);
    return new DeviceReplacementService(
      new DeviceLookupService(registry),
      {} as never,
      {} as never,
      {} as never,
      { record: async () => ({ definition }) } as never,
      { findDeviceNodes: async () => [{ ...first, flow }] } as never,
      {
        loadCanvas: async (id: number) =>
          id === flow.id
            ? {
                nodes: [first, ...other],
                edges: other.map((node) => ({ source: 'a', target: (node as { id: string }).id })),
              }
            : { nodes: [{ id: 'in', type: 'link.in' }, reader], edges: [{ source: 'in', target: 'reader' }] },
      } as never,
      { read: async () => null } as never,
      {} as never,
    );
  };
  const reader = { id: 'reader', type: 'output.log', data: { text: '{{press.data.payload}}' } };
  const viewer = { id: 1, effectivePermissions: new Set<string>() } as never;
  const matches: Matches = { events: { twice: { part: 'main', key: 'action', filters: { action: 'double' } } } };

  it('says what its flows use and what that probably is', async () => {
    expect((await rigOf().matching(ref, { to })).used).toEqual([
      { kind: 'events', key: 'twice', name: { en: 'Twice', de: 'Twice' }, suggestion: matches.events?.['twice'] },
    ]);
  });

  it('changes nothing while a later step reads what the other device says differently', async () => {
    const log = (text: string) => ({ id: 'b', type: 'output.log', position: { x: 0, y: 0 }, data: { text } });
    const preview = async (text: string) => (await rigOf([log(text)]).preview(ref, { to, matches }, viewer)).flows;
    const conflict = (code: string) => [{ status: 'conflict', conflicts: [{ code }] }];
    expect(await preview('{{press.data.payload}}')).toMatchObject(conflict('message_data'));
    // "twice" becomes "action": an If that compares it would never be true again.
    expect(await preview('{{press.event}}')).toMatchObject(conflict('result_read'));
    expect(await preview('{{press.deviceId}}')).toMatchObject(conflict('result_read'));
    expect(await preview('{{press.observedAt}} {{press.deviceName}}')).toMatchObject([{ status: 'convertible' }]);
    // Another node's data is none of its business.
    expect(await preview('{{express.data.payload}} {{press.events}}')).toMatchObject([{ status: 'convertible' }]);
    expect(await preview('{{json this}}')).toMatchObject(conflict('result_read'));
  });

  it('follows the data into the flows it is sent to', async () => {
    const send = (data: object) => ({ id: 'b', type: 'link.out', position: { x: 0, y: 0 }, data });
    const preview = async (data: object) => (await rigOf([send(data)]).preview(ref, { to, matches }, viewer)).flows;
    const conflicts = (code: string) => [{ status: 'conflict', conflicts: [{ code }] }];
    expect(await preview({ targets: [{ flowId: 8, nodeId: 'in' }] })).toMatchObject(conflicts('message_data'));
    // It arrives after the step that would read it.
    expect(await preview({ targets: [{ flowId: 8, nodeId: 'reader-2' }] })).toMatchObject([{ status: 'convertible' }]);
    expect(await preview({ mode: 'byName', name: 'press' })).toMatchObject(conflicts('result_read'));
  });

  it('leaves out what a step reads that never gets the result', async () => {
    const log = { id: 'b', type: 'output.log', position: { x: 0, y: 0 }, data: { text: '{{press.data.payload}}' } };
    const before = laterStepConflicts(
      [{ id: 'a', type: trigger.type, before: trigger.data, after: trigger.data }],
      { nodes: [trigger, log], edges: [{ source: 'b', target: 'a' }] },
      { from: { device: ref, description: plug }, to: { device: to, description: zigbee }, parts: {} },
    );
    expect(before).toEqual([]);
    const node = (id: string, data: object, type = 'output.log') => ({ id, type, data });
    const own = node('c', { label: 'press' }, 'output.device.control');
    const chain = (...ids: string[]) => ids.slice(1).map((target, index) => ({ source: ids[index], target }));
    const found = (edges: { source: string; target: string }[]) =>
      laterStepConflicts(
        [{ id: 'a', type: trigger.type, before: trigger.data, after: trigger.data }],
        { nodes: [trigger, log, own], edges },
        { from: { device: ref, description: plug }, to: { device: to, description: zigbee }, parts: {} },
      ).map(({ code }) => code);
    // Another device step under the same label puts its own result there, on this way only.
    expect(found(chain('a', 'c', 'b'))).toEqual([]);
    expect(found([...chain('a', 'c', 'b'), ...chain('a', 'b')])).toEqual(['message_data']);
    expect(found(chain('a', 'b', 'a'))).toEqual(['message_data']);
  });

  it('refuses matches it cannot read', async () => {
    await expect(rigOf().preview(ref, { to, matches: { states: { a: {} } } as never }, viewer)).rejects.toThrow(
      'cannot be read',
    );
  });

  it('lets a flow ignore a lost connection no longer only when a person says so', async () => {
    const health = { ...trigger, type: 'input.device.health-changed', data: { ...ref, ignoreConnectionLoss: true } };
    const preview = async (more: object) => (await rigOf([], health).preview(ref, { to, ...more }, viewer)).flows;
    expect(await preview({})).toMatchObject([{ status: 'conflict', conflicts: [{ code: 'connection_loss' }] }]);
    expect(await preview({ dropIgnoreConnectionLoss: true })).toMatchObject([{ status: 'convertible' }]);
  });
});
