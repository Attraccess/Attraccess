import type { StoppedFlowRecord } from '@attraccess/application-models';
import { BadRequestException, ConflictException, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { DeviceFlowRig } from '../../devices/testing/device-flow-rig.test-fixture';
import { EncryptionService } from '../../encryption/encryption.service';
import { ResourceFlowSaveDto } from './dto/index';
import { FakeFlowGraphStore, FakeFlowResourceDirectory } from './fixtures/fake-flow-graph-store.test-fixture';
import { GLOBAL_FLOWS, flowsOfResource, NamedFlowsService } from './named-flows.service';
import { ResourceFlowsService } from './resource-flows.service';
import { noFlowEditSessions } from './edit-session/no-edit-mode.test-fixture';

const ACTOR = { id: 1, authenticationMethod: 'session' } as const;
const encryption = new EncryptionService(new ConfigService({ app: { AUTH_SESSION_SECRET: 'a secret of this test' } }));
const position = { x: 0, y: 0 };
const old = {
  nodes: [
    { id: 'h', type: 'output.http.sendRequest', position, data: { url: 'http://me:geheim@host', method: 'GET' } },
  ],
  edges: [],
};
const stopped: StoppedFlowRecord = {
  stoppedAt: '2026-12-01T10:00:00.000Z',
  canvas: encryption.encrypt(JSON.stringify(old)),
  problems: [],
  receivers: [],
  deviceNodes: [],
};
const canvasOf = (...types: string[]) =>
  ({ nodes: types.map((type, index) => ({ id: `n${index}`, type, position, data: {} })), edges: [] }) as never as {
    nodes: ResourceFlowSaveDto['nodes'];
    edges: [];
  };
const started = canvasOf('input.resource.usage.started');

describe('saving over old and stopped flows', () => {
  const rig = new DeviceFlowRig();
  let graph: FakeFlowGraphStore;
  let flows: NamedFlowsService;

  beforeEach(() => {
    graph = new FakeFlowGraphStore();
    const directory = new FakeFlowResourceDirectory();
    directory.addResource(1);
    graph.addFlow({ name: 'Laser', scope: 'resource', resourceId: 1, stopped: { stoppedAt: 'x', problemCount: 1 } });
    graph.addFlow({ name: 'Global', stopped: { stoppedAt: 'x', problemCount: 1 } });
    graph.addFlow({ name: 'Fine', scope: 'resource', resourceId: 1 });
    graph.stopped.set(1, stopped).set(2, stopped);
    const rules = new ResourceFlowsService(graph, directory, rig.schemas);
    flows = new NamedFlowsService(
      graph,
      rules,
      {} as never,
      directory,
      { emit: jest.fn() } as never,
      encryption,
      noFlowEditSessions(),
    );
  });
  afterEach(() => jest.restoreAllMocks());
  afterAll(() => rig.stop());

  const owner = flowsOfResource(1);
  const CASES = [
    ['resource', owner, 1],
    ['global', GLOBAL_FLOWS, 2],
  ] as const;

  it.each(CASES)('keeps a stopped %s flow when the save does not say that it repairs it', async (_scope, of, id) => {
    for (const body of [started, { ...started, repairsStoppedFlow: false }]) {
      const refused = flows.saveCanvas(of, id, body, ACTOR);
      await expect(refused).rejects.toBeInstanceOf(ConflictException);
      await expect(refused).rejects.toThrow('waits for its repair');
      await expect(refused).rejects.toMatchObject({ status: 409, response: { code: 'FLOW_STOPPED' } });
    }
    expect(graph.stopped.get(id)).toBe(stopped);
    expect(graph.auditEvents).toEqual([]);
  });

  it.each(CASES)('repairs a stopped %s flow and keeps the old one in the audit log', async (_scope, of, id) => {
    await flows.saveCanvas(of, id, { ...started, repairsStoppedFlow: true }, ACTOR);
    expect(graph.stopped.has(id)).toBe(false);
    const [{ details }] = graph.auditEvents;
    expect(details).toMatchObject({ 'before.nodeCount': 1, removedNodeCount: 1, addedNodeCount: 1 });
    const { nodes } = JSON.parse(details?.['before.snapshot'] as string);
    expect(nodes).toEqual([{ ...old.nodes[0], data: { url: 'http://me:[redacted]@host', method: 'GET' } }]);
  });

  it.each(CASES)('keeps a deleted stopped %s flow in the audit log', async (_scope, of, id) => {
    await flows.delete(of, id, ACTOR);
    const [{ details }] = graph.auditEvents;
    expect(details).toMatchObject({ 'before.nodeCount': 1 });
    expect(details?.['before.snapshot']).toContain('output.http.sendRequest');
    expect(JSON.stringify(details)).not.toContain('geheim');
  });

  it('lets a flow be repaired and deleted whose old canvas cannot be read any more', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    graph.stopped.set(1, { ...stopped, canvas: 'v1.broken' }).set(2, { ...stopped, canvas: 'v1.broken' });
    await flows.saveCanvas(owner, 1, { ...started, repairsStoppedFlow: true }, ACTOR);
    await flows.delete(GLOBAL_FLOWS, 2, ACTOR);
    expect(graph.auditEvents.map(({ details }) => details?.['before.nodeCount'])).toEqual([0, 0]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('refuses unknown nodes in a repair, while other flows may keep a node of a missing plugin', async () => {
    const unknown = canvasOf('input.resource.usage.started', 'plugin.gone.node');
    const refused = flows.saveCanvas(owner, 1, { ...unknown, repairsStoppedFlow: true }, ACTOR);
    await expect(refused).rejects.toMatchObject({
      status: 400,
      response: {
        message: ['Node n1 has the unknown type plugin.gone.node'],
        nodes: [{ nodeId: 'n1' }],
        code: 'FLOW_NODES_UNKNOWN',
      },
    });
    expect(graph.stopped.get(1)).toBe(stopped);
    const { validationErrors } = await flows.saveCanvas(owner, 3, unknown, ACTOR);
    expect(validationErrors).toHaveLength(1);
  });

  it.each([
    ['input.mqtt.message.received', 'input.device.event'],
    ['processing.mqtt.waitForMessage', 'processing.device.wait'],
    ['output.mqtt.sendMessage', 'output.device.control'],
    ['output.http.sendRequest', 'output.device.control'],
    ['output.companion.lock-pc', 'output.device.control'],
    ['output.companion.unlock-pc', 'output.device.control'],
    ['input.companion.idle', 'input.device.event'],
    ['input.companion.active', 'input.device.event'],
    ['input.companion.foreground_app_changed', 'input.device.event'],
    ['input.companion.usb_device_connected', 'input.device.event'],
    ['input.companion.usb_device_disconnected', 'input.device.event'],
  ])('refuses %s of an earlier version and names %s', async (type, replacement) => {
    for (const [id, flag] of [
      [3, {}],
      [1, { repairsStoppedFlow: true }],
    ] as const) {
      const refused = flows.saveCanvas(owner, id, { ...canvasOf(type), ...flag }, ACTOR);
      await expect(refused).rejects.toBeInstanceOf(BadRequestException);
      await expect(refused).rejects.toMatchObject({
        response: { message: [expect.stringContaining(`use ${replacement} instead`)], code: 'FLOW_NODES_REPLACED' },
      });
    }
    expect(graph.auditEvents).toEqual([]);
  });

  it('takes the flag as a boolean only', () => {
    const errorsOf = (repairsStoppedFlow: unknown) =>
      validateSync(plainToInstance(ResourceFlowSaveDto, { nodes: [], edges: [], repairsStoppedFlow }));
    expect(errorsOf(undefined)).toEqual([]);
    expect(errorsOf(true)).toEqual([]);
    expect(errorsOf('true')).toHaveLength(1);
  });
});
