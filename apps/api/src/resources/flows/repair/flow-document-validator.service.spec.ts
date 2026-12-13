import type { FlowRepairProblem } from '@attraccess/application-models';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from '../fixtures/fake-flow-graph-store.test-fixture';
import { GLOBAL_FLOWS, flowsOfResource } from '../named-flows.service';
import { ResourceFlowsService } from '../resource-flows.service';
import { FlowDocumentValidatorService } from './flow-document-validator.service';

const at = { position: { x: 0, y: 0 } };
const node = (id: string, type: string, data: object = {}) => ({ id, type, data, ...at });
const control = (data: object = {}) =>
  node('c', 'output.device.control', {
    provider: 'fake',
    deviceId: 'plug',
    parts: ['main'],
    action: 'on',
    label: 'plug',
    ...data,
  });
const edge = (source: string, target: string, handles: object = {}) => ({
  id: `${source}-${target}`,
  source,
  target,
  ...handles,
});

describe('FlowDocumentValidatorService', () => {
  let graph: FakeFlowGraphStore;
  let rig: DeviceFlowRig;
  let fake: FakeDeviceProvider;
  let directory: FakeFlowResourceDirectory;
  let validator: FlowDocumentValidatorService;
  const canSeeResource = jest.fn(async (id: number) => id !== 9);

  beforeEach(() => {
    graph = new FakeFlowGraphStore();
    directory = new FakeFlowResourceDirectory();
    directory.addResource(1);
    rig = new DeviceFlowRig();
    fake = new FakeDeviceProvider();
    rig.offer('fake', fake);
    validator = new FlowDocumentValidatorService(new ResourceFlowsService(graph, directory, rig.schemas), rig.registry);
  });
  afterEach(() => rig.stop());

  const validate = (nodes: object[], edges: object[] = [], options: { global?: boolean; flowId?: number } = {}) =>
    validator.validate(JSON.stringify({ version: 2, nodes, edges }), {
      owner: options.global ? GLOBAL_FLOWS : flowsOfResource(1),
      flowId: options.flowId,
      canSeeResource,
    });
  const problem = (about: Partial<FlowRepairProblem>) => expect.objectContaining(about);

  it('finds nothing wrong with a good flow, and names the only output and input of a node', async () => {
    const { canvas, problems } = await validate(
      [
        node('s', 'input.resource.usage.started'),
        control({ action: 'dim', arg_level: '{{multiply a 2}}' }),
        node('w', 'processing.wait', { duration: 1, unit: 'seconds' }),
      ],
      [edge('s', 'c'), edge('c', 'w')],
    );
    expect(problems).toEqual([]);
    expect(canvas?.edges).toEqual([
      { id: 's-c', source: 's', sourceHandle: 'output', target: 'c', targetHandle: 'input' },
      { id: 'c-w', source: 'c', sourceHandle: 'output', target: 'w', targetHandle: 'input' },
    ]);
  });

  it('passes on what is wrong with the text itself', async () => {
    const target = { owner: GLOBAL_FLOWS, canSeeResource };
    expect(await validator.validate('nothing', target)).toMatchObject({
      canvas: null,
      problems: [{ code: 'not_a_flow' }],
    });
    expect((await validator.validate('"token": "geheim"', target)).document).not.toContain('geheim');
    const old = await validator.validate('{"nodes":[],"edges":[]}', target);
    expect(old).toMatchObject({ canvas: { nodes: [] }, problems: [{ code: 'old_file_version' }] });
  });

  it('gives the text to show without login data, and the canvas as it is', async () => {
    const data = { url: 'http://me:geheim@h/x', headers: { 'X-Key': 'geheim' } };
    const text = JSON.stringify({ version: 1, nodes: [node('a', 'output.http.sendRequest', data)], edges: [] });
    const { canvas, document } = await validator.validate(text, { owner: GLOBAL_FLOWS, canSeeResource });
    expect(document).not.toContain('geheim');
    expect(JSON.parse(document)).toMatchObject({ nodes: [{ id: 'a' }], edges: [] });
    expect(canvas?.nodes[0].data).toEqual(data);
    const today = await validate([node('b', 'input.button')]);
    expect(JSON.parse(today.document).version).toBe(2);
  });

  it('names each old or unknown node once, with what replaced it', async () => {
    const { problems } = await validate([
      node('m', 'output.mqtt.sendMessage', { name: 'Off', topic: '{{', serverId: 'x' }),
      node('i', 'input.companion.idle'),
      node('w', 'processing.mqtt.waitForMessage'),
      node('p', 'plugin.gone.node', { a: 1 }),
      node('x', 'constructor'),
    ]);
    expect(problems.map(({ nodeId, nodeName, code, details }) => [nodeId, nodeName, code, details])).toEqual([
      ['m', 'Off', 'old_node_type', { replacement: 'output.device.control' }],
      ['i', null, 'old_node_type', { replacement: 'input.device.event' }],
      ['w', null, 'old_node_type', { replacement: 'processing.device.wait' }],
      ['p', null, 'unknown_node_type', {}],
      ['x', null, 'unknown_node_type', {}],
    ]);
  });

  it('names a device that is not here, and everything wrong with the settings', async () => {
    const { problems } = await validate([
      control({ deviceId: 'elsewhere' }),
      { ...control({ provider: 'missing-plugin' }), id: 'd' },
      { ...control({ action: 'dim', arg_level: 'loud', label: '9' }), id: 'e' },
      node('f', 'processing.if', { path: '' }),
    ]);
    expect(problems).toEqual(
      expect.arrayContaining([
        problem({
          nodeId: 'c',
          nodeName: 'plug',
          field: 'deviceId',
          code: 'unknown_device',
          details: { provider: 'fake', providerName: expect.any(String), deviceId: 'elsewhere' },
        }),
        problem({
          nodeId: 'd',
          code: 'unknown_device',
          details: { provider: 'missing-plugin', providerName: 'missing-plugin', deviceId: 'plug' },
        }),
        problem({ nodeId: 'e', field: 'arg_level', expression: 'loud', code: 'invalid_setting' }),
        problem({ nodeId: 'e', field: 'label', expression: '9', code: 'invalid_setting' }),
        problem({ nodeId: 'f', field: 'path', code: 'invalid_setting' }),
      ]),
    );
    expect(problems.filter(({ nodeId, field }) => nodeId === 'c' && field === 'deviceId')).toHaveLength(1);
  });

  it('does not call a device unknown only because its provider does not answer now', async () => {
    fake.disconnect();
    expect((await validate([control()])).problems).toEqual([]);
  });

  it('passes on an error of its own', async () => {
    jest.spyOn(rig.registry, 'describe').mockRejectedValue(new Error('broken'));
    await expect(validate([control()])).rejects.toThrow('broken');
  });

  it('checks every template, and finds a login that was masked', async () => {
    const entries = [
      { key: 'a', value: '{{#if a}}' },
      { key: 'b', value: '{{shout name}}' },
      { key: 'c', value: '{{json (add 1 2)}} {{#each list}}{{this}}{{/each}} {{render}}' },
      { key: 'd', value: 'http://me:[redacted]@host' },
    ];
    const { problems } = await validate([node('s', 'processing.set-payload', { entries })]);
    expect(problems).toEqual([
      problem({ field: 'entries[0].value', expression: '{{#if a}}', code: 'broken_template' }),
      problem({
        field: 'entries[1].value',
        code: 'broken_template',
        details: { message: expect.stringContaining('shout') },
      }),
      problem({
        field: 'entries[3].value',
        code: 'invalid_setting',
        details: { message: expect.stringContaining('login') },
      }),
    ]);
  });

  it('never repeats a password from the text', async () => {
    const { problems } = await validate([
      node('s', 'processing.set-payload', { entries: [{ key: 'a', value: 'http://me:geheim@h/{{#if a}}' }] }),
    ]);
    expect(problems).toHaveLength(1);
    expect(JSON.stringify(problems)).not.toContain('geheim');
  });

  it('finds connections that lead nowhere', async () => {
    const button = node('b', 'input.button', { label: 'Go' });
    const iff = node('i', 'processing.if', {
      path: 'a',
      comparisonOperator: '=',
      comparisonValue: '1',
      comparisonValueIsPath: false,
    });
    const { problems } = await validate(
      [button, iff, node('gone', 'plugin.gone.node')],
      [
        edge('b', 'i'),
        edge('i', 'gone', { sourceHandle: 'output-true' }),
        { ...edge('i', 'gone'), id: 'no-output' },
        edge('b', 'missing'),
        edge('missing', 'i'),
        edge('i', 'b', { sourceHandle: 'output-true', targetHandle: 'input' }),
        { id: 'both', source: 'x', target: 'y' },
      ],
    );
    const broken = problems.filter(({ code }) => code === 'broken_connection');
    expect(broken.map(({ nodeId, details }) => [details.edgeId, nodeId])).toEqual([
      ['no-output', 'i'],
      ['b-missing', 'b'],
      ['missing-i', 'i'],
      ['i-b', 'i'],
      ['both', null],
    ]);
    expect(broken[1]).toMatchObject({
      nodeName: 'Go',
      details: { source: 'b', sourceHandle: 'output', target: 'missing', targetHandle: null },
    });
  });

  it('finds IDs that are used twice', async () => {
    const button = node('b', 'input.button', { label: 'Go' });
    const wait = node('w', 'processing.wait', { duration: 1, unit: 'seconds' });
    const { problems } = await validate([button, button, wait], [edge('b', 'w'), edge('b', 'w')]);
    expect(problems.map(({ details }) => details.message)).toEqual([
      'The node ID "b" is used more than once.',
      'The connection ID "b-w" is used more than once.',
    ]);
  });

  it('refuses nodes that do not work in this kind of flow', async () => {
    const { problems } = await validate([node('b', 'input.button', { label: 'Go' })], [], { global: true });
    expect(problems).toEqual([problem({ nodeId: 'b', code: 'wrong_flow_kind', details: { scope: 'global' } })]);
  });

  it('checks the meters of the resource', async () => {
    directory.meters.set(1, [4]);
    const start = (meterId: number) => node('m', 'input.resource.metering.start', { meterId });
    expect((await validate([start(4)])).problems).toEqual([]);
    expect((await validate([start(5)])).problems).toEqual([problem({ field: 'meterId', code: 'invalid_setting' })]);
  });

  it('checks every link for itself', async () => {
    const other = graph.addFlow({ name: 'Other', scope: 'resource', resourceId: 2 });
    const hidden = graph.addFlow({ name: 'Hidden', scope: 'resource', resourceId: 9 });
    graph.addNode({ id: 'in', type: 'link.in' as never, flowId: other.id, data: { name: 'A' } });
    graph.addNode({ id: 'in-hidden', type: 'link.in' as never, flowId: hidden.id, data: { name: 'B' } });
    const link = (id: string, flowId: number, nodeId: string) =>
      node(id, 'link.out', { mode: 'fixed', targets: [{ flowId, nodeId }] });

    const own = [link('l1', other.id, 'in'), link('l2', 77, 'b'), node('b', 'input.button', { label: 'Go' })];
    expect((await validate(own, [], { flowId: 77 })).problems).toEqual([
      problem({
        nodeId: 'l1',
        field: 'targets',
        details: { message: 'a flow of another resource cannot be a target' },
      }),
      problem({ nodeId: 'l2', field: 'targets', details: { message: 'b is not a "Receive from flow" node' } }),
    ]);
    expect((await validate([link('l', hidden.id, 'in-hidden')], [], { global: true })).problems).toEqual([
      problem({ nodeId: 'l', details: { message: 'A target of a "Send to flow" node is not yours to manage' } }),
    ]);
    jest.spyOn(graph, 'locateNodes').mockRejectedValue(new Error('database'));
    await expect(validate([link('l', other.id, 'in')])).rejects.toThrow('database');
  });
});
