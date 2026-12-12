// The devices a resource's flows use (ATT-1556): found through the resource's own control nodes only, read live from
// the sidecar like the device pages, never stored. Without a sidecar every device is `unknown`, none offline or missing.
import type { PluginContext, PluginFlowNodeReference } from '@attraccess/plugins-backend-sdk';
import { createMatterHarness, endpoint, health, node, type MatterHarness } from '../testing/matter-harness.test-utils';
import { readBatteries } from './overview.service';
import { MatterResourceDevicesService } from './resource-devices.service';

const POWER_SOURCE = 0x002f;
const PERCENT = 0x000c;
const LEVEL = 0x000e;

const powerSource = (endpointId: number) =>
  endpoint(endpointId, [POWER_SOURCE], {
    clusters: [
      {
        clusterId: POWER_SOURCE,
        role: 'server',
        revision: 1,
        featureMap: 0b10,
        attributeIds: [PERCENT, LEVEL],
        acceptedCommandIds: [],
      },
    ],
  });

const ref = (overrides: Partial<PluginFlowNodeReference>): PluginFlowNodeReference => ({
  id: 'flow-node-1',
  type: 'plugin.matter.control',
  resourceId: 4,
  resourceName: 'Door',
  flowId: 6,
  flowName: 'Main',
  data: { nodeId: '5', endpointIds: [1], command: 'onOff.on' },
  ...overrides,
});

describe('Matter resource devices', () => {
  let h: MatterHarness;
  let nodes: PluginFlowNodeReference[];
  let findNodes: jest.Mock;
  let service: MatterResourceDevicesService;

  beforeEach(() => {
    h = createMatterHarness();
    h.fake.nodes = [
      node('5', { nodeLabel: 'Front door', endpoints: [endpoint(0, [0x0028]), endpoint(1, [0x0006]), powerSource(2)] }),
      node('6', { nodeLabel: null, productName: 'Plug', endpoints: [endpoint(0, [0x0028]), endpoint(1, [0x0006])] }),
    ];
    h.fake.attributes.set('5', [
      { endpointId: 2, clusterId: POWER_SOURCE, attributeId: PERCENT, value: 10 as never },
      { endpointId: 2, clusterId: POWER_SOURCE, attributeId: LEVEL, value: 2 as never },
    ]);
    h.fake.health.set('6', health('6', { state: 'unreachable', stateSince: '2030-01-01T00:00:00.000Z' }));
    nodes = [];
    findNodes = jest.fn(async () => nodes);
    const context = { ...h.context, hostData: { flows: { findNodes } } } as unknown as PluginContext;
    service = new MatterResourceDevicesService(context, h.reads, h.state);
  });
  afterEach(() => h.close());

  it("asks only for the resource's Matter nodes and reads nothing without them", async () => {
    expect(await service.list(4)).toEqual({ resourceId: 4, sidecarAvailable: true, devices: [], missing: [] });
    expect(findNodes).toHaveBeenCalledWith({
      typePrefix: 'plugin.matter.',
      resourceId: 4,
      orderById: true,
      limit: 500,
    });
    expect(h.fake.requests).toEqual([]);
  });

  it('counts the one part of a state node and the lack of one of a health node', async () => {
    nodes = [
      ref({ id: 'a' }),
      ref({ id: 'b', type: 'plugin.matter.read-state', data: { nodeId: '5', endpointId: 3, value: 'onOff.on' } }),
      ref({ id: 'c', type: 'plugin.matter.health-changed', data: { nodeId: '5', startWhen: 'any' } }),
    ];
    const { devices } = await service.list(4);
    expect(devices.map((device) => [device.nodeId, device.endpointIds, device.flows.length])).toEqual([
      ['5', [1, 3], 3],
    ]);
  });

  it('groups the nodes by device with their endpoints, health, batteries and flows', async () => {
    nodes = [
      ref({ id: 'a' }),
      ref({ id: 'b', flowId: 9, flowName: 'Lock', data: { nodeId: '5', endpointIds: [1, 3] } }),
      ref({ id: 'c', data: { nodeId: '6', endpointIds: [1] } }),
    ];
    const result = await service.list(4);
    expect(
      result.devices.map((device) => [device.nodeId, device.name, device.health.state, device.endpointIds]),
    ).toEqual([
      ['5', 'Front door', 'reachable', [1, 3]],
      ['6', 'Plug', 'unreachable', [1]],
    ]);
    expect(result.devices[0].batteries).toEqual([
      { endpointId: 2, name: 'Front door', percent: 5, chargeLevel: 'critical', attention: true },
    ]);
    expect(result.devices[0].flows).toEqual([
      { flowNodeId: 'a', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=a' },
      { flowNodeId: 'b', flowId: 9, flowName: 'Lock', href: '/resources/4/flows/9?node=b' },
    ]);
    expect(result.devices[1].health.since).toBe('2030-01-01T00:00:00.000Z');
  });

  it('never counts a node of another resource or of a global flow', async () => {
    nodes = [
      ref({ id: 'own' }),
      ref({ id: 'other', resourceId: 5, data: { nodeId: '6' } }),
      ref({ id: 'global', resourceId: null, data: { nodeId: '6' } }),
    ];
    const result = await service.list(4);
    expect(result.devices.map((device) => device.nodeId)).toEqual(['5']);
    expect(result.missing).toEqual([]);
  });

  it('reports a node that is no longer in the fabric, with the flows that name it', async () => {
    nodes = [ref({ id: 'gone', data: { nodeId: '99' } }), ref({ id: 'broken', data: { nodeId: 7 } })];
    expect(await service.list(4)).toEqual({
      resourceId: 4,
      sidecarAvailable: true,
      devices: [],
      missing: [
        {
          nodeId: '99',
          flows: [{ flowNodeId: 'gone', flowId: 6, flowName: 'Main', href: '/resources/4/flows/6?node=gone' }],
        },
      ],
    });
  });

  it('reports every device as unknown, never offline or missing, while the sidecar is not connected', async () => {
    nodes = [ref({}), ref({ id: 'gone', data: { nodeId: '99' } })];
    h.fake.setState('degraded');
    const result = await service.list(4);
    expect(result.sidecarAvailable).toBe(false);
    expect(result.missing).toEqual([]);
    expect(result.devices.map((device) => [device.nodeId, device.name, device.health.state])).toEqual([
      ['5', 'Matter 5', 'unknown'],
      ['99', 'Matter 99', 'unknown'],
    ]);
  });

  it('lists a device whose batteries cannot be read without them', async () => {
    nodes = [ref({})];
    h.fake.handlers['nodes.state.get'] = () => {
      throw new Error('boom');
    };
    const [device] = (await service.list(4)).devices;
    expect(device).toMatchObject({ nodeId: '5', batteries: [] });
  });

  it('passes sleeping, stale and faulted devices through with their health view', async () => {
    h.fake.nodes.push(
      node('7', { nodeLabel: 'Sensor', endpoints: [endpoint(0, [0x0028])] }),
      node('8', { nodeLabel: 'Lock', endpoints: [endpoint(0, [0x0028])] }),
    );
    h.fake.health.set('6', health('6', { state: 'sleeping', stateSince: '2030-01-01T00:00:00.000Z' }));
    h.fake.health.set('7', health('7', { state: 'stale', lastAliveAt: '2030-01-02T00:00:00.000Z' }));
    h.fake.health.set('8', health('8', { state: 'faulted', fault: 'lock_jammed' }));
    nodes = ['6', '7', '8'].map((nodeId) => ref({ id: `n${nodeId}`, data: { nodeId } }));
    const result = await service.list(4);
    expect(result.devices.map((device) => [device.nodeId, device.health.state, device.health.fault])).toEqual([
      ['6', 'sleeping', null],
      ['7', 'stale', null],
      ['8', 'faulted', { code: 'lock_jammed' }],
    ]);
    expect(result.devices[0].health.since).toBe('2030-01-01T00:00:00.000Z');
    expect(result.devices[1].health.lastContactAt).toBe('2030-01-02T00:00:00.000Z');
  });

  it('reads the batteries of each node in node order, a node without a battery endpoint without asking', async () => {
    const live = await h.reads.liveNodes();
    const byId = (nodeId: string) => live.find((entry) => entry.node.nodeId === nodeId) as (typeof live)[number];
    h.fake.requests.length = 0;
    const rows = await readBatteries(h.state, [byId('6'), byId('5')]);
    expect(rows[0]).toEqual([]);
    expect(rows[1]).toMatchObject([
      { nodeId: '5', endpointId: 2, percent: 5, chargeLevel: 'critical', attention: true },
    ]);
    expect(h.fake.sent('nodes.state.get').map((options) => JSON.stringify(options))).toEqual([
      expect.stringContaining('"5"'),
    ]);
  });
});
