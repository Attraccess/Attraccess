// Topics on which known devices say whether they are online become the online report of the device.
import type { CustomDeviceDefinition } from '@attraccess/application-models';
import { convert, edges, flow, node } from './flow-builder.test-fixture';
import type { Data, Flow, FlowNode } from './flows';

const heard = (topic: string, id = 'heard', serverId = 1): FlowNode =>
  node(id, 'input.mqtt.message.received', { serverId, topic });
const send = (topic: string, serverId = 1): FlowNode =>
  node('send', 'output.mqtt.sendMessage', { serverId, topic, payload: 'ON' });
const iff = (path: string, comparisonValue: unknown, own: Data = {}): FlowNode =>
  node('if', 'processing.if', {
    path,
    comparisonOperator: '=',
    comparisonValue,
    comparisonValueIsPath: false,
    ...own,
  });
const healthy = node('up', 'output.resource.health.set', { status: 'healthy', identifier: 'plug', reason: '' });
const unhealthy = node('down', 'output.resource.health.set', {
  status: 'unhealthy',
  identifier: 'plug',
  reason: 'No power at the plug',
});
const WIRES = edges('heard>if', 'if:output-true>up', 'if:output-false>down');

const watch = (topic: string, condition: FlowNode, own: Partial<Flow> = {}, ...more: FlowNode[]): Flow =>
  flow([heard(topic), condition, healthy, unhealthy, ...more], { edges: WIRES, ...own });

function convertAll(...flows: Flow[]) {
  const { flows: results, devices } = convert(flows);
  expect(results.flatMap(({ problems }) => problems)).toEqual([]);
  const nodeOf = (id: string, index = 0) => results[index].nodes.find((found) => found.id === id) as FlowNode;
  const deviceOf = (id: string, index = 0) =>
    devices.find((device) => device.id === nodeOf(id, index).data.deviceId) as (typeof devices)[number];
  return { results, devices, nodeOf, deviceOf };
}

const connected = (availability: Omit<NonNullable<CustomDeviceDefinition['availability']>, 'connectionId'>) => ({
  connectionId: 'mqtt_1',
  ...availability,
});

describe('online reports', () => {
  it.each([
    [
      'Zigbee2MQTT, JSON',
      'zigbee2mqtt/Lamp/availability',
      iff('payload.state', 'online'),
      { path: 'state', online: 'online', offline: 'offline' },
    ],
    [
      'Zigbee2MQTT, text',
      'zigbee2mqtt/Hall/Lamp/availability',
      iff('payload', 'online'),
      { path: null, online: 'online', offline: 'offline' },
    ],
    ['Tasmota', 'tele/plug/LWT', iff('payload', 'Online'), { path: null, online: 'Online', offline: 'Offline' }],
    ['Shelly', 'shellies/plug-1/online', iff('payload', 'true'), { path: null, online: 'true', offline: 'false' }],
    ['Shelly, Gen 2', 'shellyplus1-a1/online', iff('payload', true), { path: null, online: 'true', offline: 'false' }],
  ])('take over the topic of %s', (_name, topic, condition, words) => {
    const { results, devices, nodeOf, deviceOf } = convertAll(watch(topic, condition));
    expect(devices).toHaveLength(1);
    expect(devices[0].name).toBe('Laser');
    expect(devices[0].definition).toMatchObject({
      connections: [{ id: 'mqtt_1', kind: 'mqtt', serverId: 1 }],
      availability: connected({ topic, ...words }),
      events: [],
      actions: [],
    });
    expect(nodeOf('heard')).toEqual({
      id: 'heard',
      type: 'input.device.health-changed',
      data: {
        provider: 'custom',
        deviceId: deviceOf('heard').id,
        startWhen: 'becomes',
        states: ['reachable', 'unreachable'],
        checkCurrent: true,
        ignoreConnectionLoss: true,
        label: 'device',
      },
    });
    expect(nodeOf('if').data).toMatchObject({
      path: 'device.health',
      comparisonOperator: '=',
      comparisonValue: 'reachable',
      comparisonValueIsPath: false,
    });
    // The identifier and the reason are the same as before.
    expect([nodeOf('up'), nodeOf('down')]).toEqual([healthy, unhealthy]);
    expect(results[0].converted).toBe(true);
  });

  it.each([
    ['Shelly', 'bench/plug/online', 'bench/plug/command/switch:0', iff('payload', 'true')],
    ['Shelly', 'bench/plug/online', 'bench/plug/rpc', iff('payload', 'true')],
    ['Zigbee2MQTT', 'home/Lamp/availability', 'home/Lamp/set', iff('payload.state', 'online')],
    ['Tasmota', 'tele/plug/LWT', 'cmnd/plug/POWER', iff('payload', 'Online')],
  ])('know %s with a name of its own by what else is sent to it', (_name, topic, command, condition) => {
    const { devices, deviceOf } = convertAll(
      watch(topic, condition),
      flow([node('start', 'input.resource.usage.started'), send(command)], { id: 2 }),
    );
    expect(devices).toHaveLength(1);
    expect(deviceOf('heard')).toBe(deviceOf('send', 1));
    expect(devices[0].definition).toMatchObject({ availability: { topic }, events: [] });
    expect(devices[0].definition.actions).toHaveLength(1);
  });

  it.each([
    ['offline', '=', 'unreachable'],
    ['offline', '!=', 'reachable'],
    ['online', '!=', 'unreachable'],
  ])('turn a comparison with %s and %s into the same decision', (word, comparisonOperator, health) => {
    const { nodeOf } = convertAll(watch('zigbee2mqtt/Lamp/availability', iff('payload', word, { comparisonOperator })));
    expect(nodeOf('if').data).toMatchObject({ comparisonOperator: '=', comparisonValue: health });
  });

  it.each([
    ['an unknown topic of that name', 'bench/plug/online', iff('payload', 'true')],
    ['an availability nobody else shows to be Zigbee2MQTT', 'bench/plug/availability', iff('payload', 'online')],
    ['a last will of something else', 'bench/plug/LWT', iff('payload', 'Online')],
    ['the Zigbee2MQTT bridge', 'zigbee2mqtt/availability', iff('payload', 'online')],
    ['many devices at once', 'zigbee2mqtt/+/availability', iff('payload.state', 'online')],
    ['a format that nothing shows', 'zigbee2mqtt/Lamp/availability', iff('payload.other', 'online')],
  ])('leave %s a message', (_name, topic, condition) => {
    const { devices, nodeOf } = convertAll(watch(topic, condition));
    expect(nodeOf('heard').type).toBe('input.device.event');
    expect(nodeOf('if').data).toEqual({ ...condition.data, path: `device.data.${condition.data.path}` });
    expect(devices[0].definition).toMatchObject({ availability: null, events: [{ topic }] });
  });

  it('see the format in another flow of the same Zigbee2MQTT', () => {
    const { nodeOf, devices } = convertAll(
      flow([heard('zigbee2mqtt/Fan/availability'), healthy], { resourceId: 2 }),
      watch('zigbee2mqtt/Lamp/availability', iff('payload.state', 'online'), { id: 2 }),
    );
    expect(nodeOf('heard').type).toBe('input.device.health-changed');
    expect(devices.map(({ definition }) => definition.availability?.path)).toEqual(['state', 'state']);
  });

  it.each([['payload.state', 'payload'] as const, ['payload', 'payload.state'] as const])(
    'leave a topic a message when flows expect %s and %s of it',
    (first, second) => {
      const topic = 'zigbee2mqtt/Lamp/availability';
      const third = flow([heard(topic), healthy], { id: 3, resourceId: 3 });
      const { nodeOf, devices } = convertAll(
        watch(topic, iff(first, 'online')),
        watch(topic, iff(second, 'online'), { id: 2, resourceId: 2 }),
        third,
      );
      for (const index of [0, 1, 2]) expect(nodeOf('heard', index).type).toBe('input.device.event');
      expect(devices.map(({ definition }) => definition.availability)).toEqual([null, null, null]);
    },
  );

  it('do not take over the format of another Zigbee2MQTT with a similar base topic', () => {
    const { nodeOf } = convertAll(
      flow([heard('home/z1/Fan/availability'), healthy], { resourceId: 2 }),
      watch('home/z2/Lamp/availability', iff('payload.state', 'online'), { id: 2 }),
      flow([node('start', 'input.resource.usage.started'), send('home/z1/Fan/set')], { id: 3, resourceId: 3 }),
      flow([node('start', 'input.resource.usage.started'), send('home/z2/Lamp/set')], { id: 4, resourceId: 4 }),
    );
    expect(nodeOf('heard').type).toBe('input.device.event');
    expect(nodeOf('heard', 1).type).toBe('input.device.health-changed');
  });

  it('leave a known topic a message when its flow expects other words', () => {
    const { nodeOf, devices } = convertAll(watch('shelly-test/online', iff('payload', '1')));
    expect(nodeOf('heard').type).toBe('input.device.event');
    expect(devices[0].definition.availability).toBeNull();
  });

  it.each([
    ['a node reads the message', [node('say', 'processing.error', { message: '{{topic}}' })], ['if:output-true>say']],
    ['a node acts with it', [send('bench/lamp')], ['if:output-true>send']],
    ['the reason has the message in it', [{ ...unhealthy, id: 'say', data: { reason: '{{payload}}' } }], ['if>say']],
    ['something else leads there too', [node('button', 'input.button')], ['button>if']],
  ])('keep the messages when %s, and still know the report', (_name, more, wires) => {
    const topic = 'shellies/plug/online';
    const { nodeOf, devices } = convertAll(
      watch(topic, iff('payload', 'true'), { edges: [...WIRES, ...edges(...wires)] }, ...more),
    );
    expect(nodeOf('heard').type).toBe('input.device.event');
    expect(nodeOf('if').data).toMatchObject({ path: 'device.data.payload' });
    const own = more.some(({ type }) => type === 'output.mqtt.sendMessage') ? null : { topic };
    expect(devices[0].definition.availability).toEqual(own && expect.objectContaining(own));
  });

  it('prepare a comparison that is not connected yet', () => {
    const { nodeOf, results } = convertAll(
      watch('zigbee2mqtt/Lamp/availability', iff('payload.state', 'online'), {
        edges: edges('if:output-true>up', 'if:output-false>down'),
      }),
    );
    expect(nodeOf('heard').type).toBe('input.device.health-changed');
    expect(nodeOf('if').data).toMatchObject({ path: 'device.health', comparisonValue: 'reachable' });
    expect(results[0].old.edges).toHaveLength(2);
  });

  it('give every further device of a resource a device of its own', () => {
    const second = [heard('tele/fan/LWT', 'fan'), { ...healthy, id: 'fan-up' }];
    const { deviceOf, devices } = convertAll(
      watch('tele/plug/LWT', iff('payload', 'Online'), { edges: [...WIRES, ...edges('fan>fan-up')] }, ...second),
      flow([node('start', 'input.resource.usage.started'), send('cmnd/plug/POWER')], { id: 2 }),
    );
    expect(devices.map(({ name }) => name).sort()).toEqual(['Laser', 'tele/fan']);
    expect(deviceOf('heard')).toBe(deviceOf('send', 1));
    expect(deviceOf('fan').definition.availability).toMatchObject({ topic: 'tele/fan/LWT' });
  });

  it('do not make a device with another MQTT server depend on the report', () => {
    const { deviceOf } = convertAll(
      watch('tele/plug/LWT', iff('payload', 'Online')),
      flow([node('start', 'input.resource.usage.started'), send('cmnd/plug/POWER', 2)], { id: 2 }),
    );
    expect(deviceOf('heard').name).toBe('tele/plug');
    expect(deviceOf('send', 1).definition.availability).toBeNull();
  });

  it('stop a flow without its MQTT server, as for every message', () => {
    const { flows } = convert([
      flow([heard('tele/plug/LWT', 'heard', 9), iff('payload', 'Online'), healthy, unhealthy], { edges: WIRES }),
    ]);
    expect(flows[0].problems).toEqual([expect.objectContaining({ code: 'missing_mqtt_server' })]);
  });
});
