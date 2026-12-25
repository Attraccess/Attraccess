import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { ConflictException } from '@nestjs/common';
import { replacedKeys } from '../../../devices/model/replaced';
import { convertNode, type Replacement } from './convert-node';
import { DeviceReplacementService } from './device-replacement.service';

const name = (en: string) => ({ en, de: en });
const onState = { key: 'on', name: name('State'), type: 'boolean' as const, readable: true };
const energy = { key: 'energy', name: name('Energy'), type: 'number' as const, unit: 'kWh', cumulative: true };
const setOn = { key: 'on', name: name('Turn on'), timeoutSeconds: 10, confirms: true };
const press = { key: 'short', name: name('Pressed briefly') };

const device = (id: string, parts: DeviceDescription['parts'], more: Partial<DeviceDescription> = {}) => ({
  id,
  name: id,
  health: { state: 'reachable' as const, reason: null, since: null },
  parts,
  ...more,
});
const part = (key: string, more: Partial<DeviceDescription['parts'][number]> = {}) => ({
  key,
  name: name(key),
  states: [onState, energy],
  events: [],
  actions: [setOn],
  ...more,
});

const shelly = device('AABB', [part('switch:0', { events: [press] })], {
  replacedBy: { provider: 'zigbee2mqtt', deviceId: '0x1', parts: { 'switch:0': 'main' } },
});
const zigbee = device('0x1', [part('main')]);

const replacement = (to: DeviceDescription = zigbee): Replacement => ({
  from: { device: { provider: 'shelly', deviceId: 'AABB' }, description: shelly },
  to: { device: { provider: 'zigbee2mqtt', deviceId: to.id }, description: to },
  parts: { 'switch:0': 'main' },
});
const ref = { provider: 'shelly', deviceId: 'AABB' };
const control = { ...ref, parts: ['switch:0'], action: 'on', label: 'start_1' };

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
    const node = { type: 'processing.device.read-state', data: { ...ref, part: 'switch:0', state: 'energy' } };
    expect(convertNode(node, replacement(wh))).toMatchObject({ conflict: { code: 'state_differs' } });
    const gauge = device('0x1', [part('main', { states: [{ ...energy, cumulative: false }] })]);
    expect(convertNode(node, replacement(gauge))).toMatchObject({ conflict: { code: 'state_differs' } });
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
});

describe('a replaced device', () => {
  const entry = (provider: string, description: DeviceDescription) => ({
    device: { provider, deviceId: description.id },
    description,
  });

  it('is left out only while the other one is there', () => {
    expect([...replacedKeys([entry('shelly', shelly), entry('zigbee2mqtt', zigbee)])]).toEqual(['["shelly","AABB"]']);
    expect(replacedKeys([entry('shelly', shelly)]).size).toBe(0);
  });
});

describe('replacing a device in flows', () => {
  const flow = (id: number, resourceId: number | null, stopped = false) => ({
    id,
    name: `Flow ${id}`,
    enabled: true,
    stopped,
    scope: resourceId === null ? ('global' as const) : ('resource' as const),
    resourceId,
    resourceName: resourceId === null ? null : `Resource ${resourceId}`,
  });
  const canvas = (data: object) => ({
    nodes: [{ id: 'n1', type: 'output.device.control', position: { x: 0, y: 0 }, data }],
    edges: [],
  });
  const flows = [flow(1, 7), flow(2, 8), flow(3, 9), flow(4, null), flow(5, 10, true), flow(6, 11)];
  const rewrite = jest.fn();
  const clearEntry = jest.fn().mockResolvedValue(undefined);
  const lookup = {
    find: jest.fn(async ({ provider }: { provider: string }) => ({
      description: provider === 'shelly' ? shelly : zigbee,
      missing: null,
    })),
    nameOf: (key: string) => key,
    registered: () => ['shelly', 'zigbee2mqtt'],
    list: jest.fn(async (key: string) => ({ provider: { key }, devices: [key === 'shelly' ? shelly : zigbee] })),
  };
  const service = new DeviceReplacementService(
    lookup as never,
    { rewriteCanvas: rewrite } as never,
    { canSee: async (_viewer: unknown, resourceId: number) => resourceId !== 11 } as never,
    {
      listForResource: async (resourceId: number) => [{ id: resourceId * 10, identifier: 'device:shelly:AABB' }],
      clearEntry,
    } as never,
    { findDeviceNodes: async () => flows.map((one) => ({ flow: one })) } as never,
    { loadCanvas: async (id: number) => canvas(id === 4 ? { ...control, parts: ['switch:9'] } : control) } as never,
    { read: async (flowId: number) => (flowId === 2 ? { userId: 1 } : null) } as never,
    { countActiveSessions: async (resourceId: number) => (resourceId === 9 ? 1 : 0) } as never,
  );
  const viewer = { id: 1, effectivePermissions: new Set<string>(), username: 'admin' } as never;

  beforeEach(() => jest.clearAllMocks());

  it('changes what can be changed and says why the rest stays', async () => {
    const report = await service.apply(ref, {}, viewer);

    expect(report.flows.map(({ flowId, status, conflicts }) => [flowId, status, conflicts[0]?.code])).toEqual([
      [1, 'converted', undefined],
      [2, 'conflict', 'being_edited'],
      [3, 'conflict', 'session_running'],
      [4, 'conflict', 'part_unknown'],
      [5, 'conflict', 'stopped'],
    ]);
    // The flow of a resource the person may not see is changed too, but only counted.
    expect(report.hidden).toEqual({ converted: 1, conflicts: 0 });
    expect(rewrite.mock.calls.map(([, flowId]) => flowId)).toEqual([1, 6]);
    expect(rewrite.mock.calls[0][3].nodes[0].data).toMatchObject({ provider: 'zigbee2mqtt', parts: ['main'] });
    expect(clearEntry.mock.calls.map(([resourceId]) => resourceId)).toEqual([7, 11]);
  });

  it('writes nothing in a preview', async () => {
    const report = await service.preview(ref, {}, viewer);
    expect(report.flows[0].status).toBe('convertible');
    expect(rewrite).not.toHaveBeenCalled();
  });

  it('keeps a flow that changed while it was converted', async () => {
    rewrite.mockRejectedValueOnce(new ConflictException());
    const report = await service.apply(ref, {}, viewer);
    expect(report.flows[0]).toMatchObject({ status: 'conflict', conflicts: [{ code: 'changed' }] });
  });

  it('shows on either page what is still left to change', async () => {
    const overview = await service.overview({ provider: 'zigbee2mqtt', deviceId: '0x1' }, viewer);
    expect(overview.replaces).toEqual([expect.objectContaining({ provider: 'shelly', deviceId: 'AABB' })]);
    expect(overview.pending).toHaveLength(1);
    expect((await service.overview(ref, viewer)).replacedBy).toMatchObject({ provider: 'zigbee2mqtt' });
  });

  it('turns the way back around', async () => {
    const report = await service.preview(
      { provider: 'zigbee2mqtt', deviceId: '0x1' },
      { to: { provider: 'shelly', deviceId: 'AABB' } },
      viewer,
    );
    expect(report.to).toEqual({ provider: 'shelly', deviceId: 'AABB' });
  });
});
