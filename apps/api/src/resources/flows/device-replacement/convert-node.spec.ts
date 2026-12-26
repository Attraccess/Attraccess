import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { DeviceAction, DeviceDescription, DevicePart } from '@attraccess/plugins-backend-sdk';
import { DEVICE_NODE_TYPES, deviceNodeKindOf, type DeviceNodeKind } from '../../../devices/flow/device-node-kind';
import type { Config } from '../../../devices/model/node-config';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import {
  DEVICE_NODE_CONFIGS,
  deviceNodeSettings,
  settingName,
} from '../../../devices/testing/device-node-settings.test-fixture';
import { FakeDeviceProvider, plugDescription } from '../../../devices/testing/fake-device-provider.test-fixture';
import { convertNode, type Replacement } from './convert-node';
import { control, device, energy, name, part, press, ref, setOn, shelly, zigbee } from './replacement.test-fixture';

const replacement = (to: DeviceDescription = zigbee): Replacement => ({
  from: { device: ref, description: shelly },
  to: { device: { provider: 'zigbee2mqtt', deviceId: to.id }, description: to },
  parts: { 'switch:0': 'main' },
});

describe('a node that moves to another device', () => {
  it('names the other device and its part, and keeps the rest', () => {
    expect(convertNode({ type: 'output.device.control', data: control }, replacement())).toEqual({
      data: { provider: 'zigbee2mqtt', deviceId: '0x1', parts: ['main'], action: 'on', label: 'start_1' },
    });
  });

  it('renames the health entry of the simple mode', () => {
    expect(
      convertNode(
        { type: 'output.resource.health.set', data: { identifier: 'device:shelly:AABB', status: 'unhealthy' } },
        replacement(),
      ),
    ).toEqual({ data: { identifier: 'device:zigbee2mqtt:0x1', status: 'unhealthy' } });
  });

  it.each([
    ['an event the other device does not have', 'input.device.event', { part: 'switch:0', event: 'short' }],
    ['a part the other device does not have', 'output.device.control', { parts: ['switch:1'], action: 'on' }],
  ])('refuses %s', (_case, type, more) => {
    expect(convertNode({ type, data: { ...ref, ...more } }, replacement())).toHaveProperty('conflict');
  });

  it('says what the replacement device lacks by the name people know, not by its key', () => {
    const silent = device('0x1', [part('main', { states: [] })]);
    const node = { type: 'processing.device.read-state', data: { ...ref, part: 'switch:0', state: 'energy' } };
    expect(convertNode(node, replacement(silent))).toMatchObject({
      conflict: {
        text: {
          en: `The replacement device has no value "${energy.name.en}".`,
          de: `Das Ersatzgerät hat keinen Wert „${energy.name.de}“.`,
        },
      },
    });
  });

  it('refuses a value that is measured in another unit or counted another way', () => {
    const wh = device('0x1', [part('main', { states: [{ ...energy, unit: 'Wh' }] })]);
    const node = { type: 'input.device.state-changed', data: { ...ref, part: 'switch:0', state: 'energy' } };
    expect(convertNode(node, replacement(wh))).toMatchObject({ conflict: { code: 'unit_differs' } });
    const gauge = device('0x1', [part('main', { states: [{ ...energy, cumulative: false }] })]);
    expect(convertNode(node, replacement(gauge))).toMatchObject({ conflict: { code: 'state_differs' } });
    // A value that is only looked at is the same either way.
    expect(convertNode({ ...node, type: 'processing.device.read-state' }, replacement(gauge))).toHaveProperty('data');
    expect(convertNode(node, replacement())).toHaveProperty('data');
  });

  it('refuses an action the other device cannot confirm', () => {
    const blind = device('0x1', [part('main', { actions: [{ ...setOn, confirms: false }] })]);
    expect(convertNode({ type: 'output.device.control', data: control }, replacement(blind))).toMatchObject({
      conflict: { code: 'action_unconfirmed' },
    });
  });

  it('refuses a number that the other device does not take', () => {
    const level = (max: number) => ({
      key: 'on',
      name: name('Level'),
      timeoutSeconds: 10,
      confirms: true,
      arguments: [{ key: 'level', name: name('Level'), type: 'number' as const, min: 0, max }],
    });
    const source = device('AABB', [part('switch:0', { actions: [level(100)] })]);
    const narrow = device('0x1', [part('main', { actions: [level(50)] })]);
    const node = { type: 'output.device.control', data: { ...control, arg_level: 80 } };
    const result = convertNode(node, { ...replacement(narrow), from: { device: ref, description: source } });
    expect(result).toMatchObject({ conflict: { code: 'argument_differs' } });
    // A template can make any value the old device took.
    const templated = convertNode(
      { type: node.type, data: { ...control, arg_level: '{{variables.level}}' } },
      { ...replacement(narrow), from: { device: ref, description: source } },
    );
    expect(templated).toMatchObject({ conflict: { code: 'argument_differs' } });
  });

  it('keeps an event filter only while the other device reports the same values', () => {
    const gesture = (values: string[], type: 'choice' | 'number' = 'choice') => ({
      ...press,
      filters: [
        { key: 'gesture', name: name('Gesture'), type, options: values.map((v) => ({ value: v, name: name(v) })) },
      ],
    });
    const source = device('AABB', [part('switch:0', { events: [gesture(['single', 'double'])] })]);
    const move = (event: object, filter: string) =>
      convertNode(
        {
          type: 'input.device.event',
          data: { ...ref, part: 'switch:0', event: 'short', filter_gesture: filter },
        },
        {
          ...replacement(device('0x1', [part('main', { events: [event as typeof press] })])),
          from: { device: ref, description: source },
        },
      );

    expect(move(gesture(['single']), 'single')).toMatchObject({ data: { deviceId: '0x1', filter_gesture: 'single' } });
    expect(move(gesture(['single']), 'double')).toMatchObject({ conflict: { code: 'filter_differs' } });
    expect(move(gesture(['single'], 'number'), 'single')).toMatchObject({ conflict: { code: 'filter_differs' } });
    expect(move(press, 'single')).toHaveProperty('conflict');
    // A filter left empty asks for nothing.
    expect(move(press, '')).toHaveProperty('data');
  });

  describe('an argument that was left empty', () => {
    const level = (more: object) =>
      ({
        ...setOn,
        arguments: [{ key: 'level', name: name('Level'), type: 'number', min: 0, max: 100, ...more }],
      }) as DeviceAction;
    const move = (before: DeviceAction, after: DeviceAction) =>
      convertNode(
        { type: 'output.device.control', data: { ...control, arg_level: '' } },
        {
          ...replacement(device('0x1', [part('main', { actions: [after] })])),
          from: { device: ref, description: device('AABB', [part('switch:0', { actions: [before] })]) },
        },
      );

    it('stays empty while both devices then do the same', () => {
      expect(move(level({}), level({}))).toHaveProperty('data');
      expect(move(level({}), setOn)).toHaveProperty('data');
      expect(move(level({ required: true, default: 40 }), level({ required: true, default: 40 }))).toHaveProperty(
        'data',
      );
      // Only suggested in the form of the first device, never sent.
      expect(move(level({ default: 40 }), level({ default: 60 }))).toHaveProperty('data');
    });

    it('is a conflict when the other device then gets something else', () => {
      const forty = level({ required: true, default: 40 });
      const differs = { conflict: { code: 'argument_differs' } };
      expect(move(forty, level({ required: true, default: 60 }))).toMatchObject(differs);
      expect(move(forty, level({}))).toMatchObject(differs);
      expect(move(level({}), forty)).toMatchObject(differs);
      expect(move(forty, setOn)).toMatchObject({ conflict: { code: 'missing' } });
      expect(move(level({}), level({ required: true }))).toMatchObject({ conflict: { code: 'argument_required' } });
    });
  });

  it('refuses a number without a unit that is measured on another scale', () => {
    const brightness = (max: number, unit?: string) =>
      part('main', { states: [{ ...energy, unit, cumulative: undefined, min: 0, max }] });
    const move = (unit?: string) =>
      convertNode(
        {
          type: 'input.device.state-changed',
          data: { ...ref, part: 'main', state: 'energy', startWhen: 'above', limit: 50 },
        },
        {
          ...replacement(device('0x1', [brightness(254, unit)])),
          from: { device: ref, description: device('AABB', [brightness(100, unit)]) },
          parts: {},
        },
      );
    expect(move()).toMatchObject({ conflict: { code: 'state_differs' } });
    expect(move('W')).toHaveProperty('data');
  });
});

/**
 * What happens to a setting: it `moves` to the other device, `stays` as it is, or is checked against what the other
 * device offers. For those, `value` is what the node has set and `without` a part of the other device that does not fit.
 */
type Rule = 'moves' | 'stays' | { value?: unknown; without?: (part: DevicePart) => DevicePart };

const nothing: Rule = { without: (one) => ({ ...one, states: [], events: [], actions: [] }) };
const filter: Rule = {
  value: 'long',
  without: (one) => ({ ...one, events: one.events.map((event) => ({ ...event, filters: [] })) }),
};
const COMMON = { provider: 'moves', deviceId: 'moves', label: 'stays' } as const;

const RULES: Record<DeviceNodeKind, Record<string, Rule>> = {
  changed: {
    ...COMMON,
    part: 'moves',
    state: nothing,
    startWhen: 'stays',
    minimumChange: 'stays',
    equals: 'stays',
    limit: 'stays',
    hysteresis: 'stays',
    minimumInterval: 'stays',
    checkCurrent: 'stays',
  },
  event: {
    ...COMMON,
    part: 'moves',
    event: nothing,
    'filter_<key>': filter,
    includeMissed: {
      value: true,
      without: (one) => ({ ...one, events: one.events.map((event) => ({ ...event, recoversMissed: false })) }),
    },
  },
  health: {
    ...COMMON,
    startWhen: 'stays',
    states: 'stays',
    checkCurrent: 'stays',
    ignoreConnectionLoss: { value: true },
  },
  read: {
    ...COMMON,
    part: 'moves',
    state: nothing,
    readFrom: {
      value: 'device',
      without: (one) => ({ ...one, states: one.states.map((state) => ({ ...state, readable: false })) }),
    },
    failureBehavior: 'stays',
  },
  wait: {
    ...COMMON,
    part: 'moves',
    waitFor: 'stays',
    state: nothing,
    condition: 'stays',
    equals: 'stays',
    limit: 'stays',
    event: nothing,
    'filter_<key>': filter,
    timeout: 'stays',
    onTimeout: 'stays',
    failureBehavior: 'stays',
  },
  control: {
    ...COMMON,
    parts: 'moves',
    action: nothing,
    'arg_<key>': {
      value: '80',
      without: (one) => ({ ...one, actions: one.actions.map((action) => ({ ...action, arguments: [] })) }),
    },
    failureBehavior: 'stays',
  },
};

describe('every setting of a device node', () => {
  const rig = new DeviceFlowRig();
  rig.offer('fake', new FakeDeviceProvider());
  afterAll(() => rig.stop());

  const parts = { main: 'socket', 'input:0': 'button' } as Record<string, string>;
  const move = (type: string, data: Config, change: (part: DevicePart) => DevicePart = (one) => one) => {
    const plug = plugDescription();
    const other = { ...plug, id: 'new', parts: plug.parts.map((one) => change({ ...one, key: parts[one.key] })) };
    return convertNode(
      { type, data },
      {
        from: { device: { provider: String(data.provider), deviceId: String(data.deviceId) }, description: plug },
        to: { device: { provider: 'other', deviceId: 'new' }, description: other },
        parts,
      },
    );
  };

  it.each(DEVICE_NODE_TYPES)('has a rule for a replacement: %s', async (type) => {
    const kind = deviceNodeKindOf(type) as DeviceNodeKind;
    const seen = new Set<string>();
    for (const config of DEVICE_NODE_CONFIGS[kind]) {
      expect(move(type, config)).toHaveProperty('data');
      for (const key of await deviceNodeSettings(rig, kind, config)) {
        const setting = settingName(key);
        const rule = RULES[kind][setting];
        if (!rule) throw new Error(`Decide what a replacement does with the setting "${setting}" of "${kind}".`);
        seen.add(setting);
        if (rule === 'stays') {
          expect(move(type, { ...config, [key]: 'as set' })).toMatchObject({ data: { [key]: 'as set' } });
        } else if (rule === 'moves') {
          const moved = move(type, config) as { data: Config };
          expect(moved.data[key]).toBeDefined();
          expect(moved.data[key]).not.toEqual(config[key]);
        } else {
          const data = 'value' in rule ? { ...config, [key]: rule.value } : config;
          if (rule.without) expect([key, move(type, data)]).toMatchObject([key, { data: { [key]: data[key] } }]);
          expect([key, move(type, data, rule.without)]).toMatchObject([key, { conflict: {} }]);
        }
      }
    }
    expect([...seen].sort()).toEqual(Object.keys(RULES[kind]).sort());
  });

  it('keeps ignoring a lost connection between two devices that administrators define', () => {
    const data = { provider: 'mqtt', deviceId: 'a', startWhen: 'any', ignoreConnectionLoss: true };
    const plug = plugDescription();
    const to = (provider: string) =>
      convertNode(
        { type: ResourceFlowNodeType.INPUT_DEVICE_HEALTH_CHANGED, data },
        {
          from: { device: { provider: 'mqtt', deviceId: 'a' }, description: plug },
          to: { device: { provider, deviceId: 'b' }, description: plug },
          parts: {},
        },
      );
    expect(to('http')).toMatchObject({ data: { ignoreConnectionLoss: true } });
    expect(to('zigbee2mqtt')).toMatchObject({ conflict: { code: 'connection_loss' } });
  });
});
