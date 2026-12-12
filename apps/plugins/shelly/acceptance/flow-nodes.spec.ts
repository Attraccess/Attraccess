// The Shelly flow nodes in resource flows, end to end (ATT-1566): the plugin in a Nest host, the host's own flow engine
// with its meter nodes over in-memory flow tables, and a fake Shelly on the network. A session is metered from the
// Shelly's energy counter, and its power starts flows.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import {
  createInMemoryPluginStorage,
  type PluginContext,
  type PluginFlowNodeDefinition,
} from '@attraccess/plugins-backend-sdk';
import { Logger, type INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { Test } from '@nestjs/testing';
import { registerPluginFlowNodes } from '../../../api/src/plugin-system/flows/node-registry';
import {
  createFakeFlowTriggerStore,
  type FakeFlowNode,
  type FakeFlowWorld,
} from '../../../api/src/resources/flows/execution/fixtures/fake-flow-trigger-store.test-fixture';
import { ResourceFlowsExecutorService } from '../../../api/src/resources/flows/execution/resource-flows-executor.service';
import { FlowLogRecorderService } from '../../../api/src/resources/flows/logs/flow-log-recorder.service';
import type {
  MeteringReport,
  MeteringRunContext,
} from '../../../api/src/resources/flows/node-executors/node-executor.interface';
import { DeviceRegistryService } from '../backend/devices/registry/service';
import { shellyStorage } from '../backend/devices/registry/storage';
import { ShellyFlowTriggerService } from '../backend/flow/trigger.service';
import plugin from '../backend/plugin';
import { FakeShelly, fetchVia, until } from '../backend/testing/fake-shelly.test-utils';
import { HostModule } from '../backend/testing/host-module.test-utils';
import { ShellyDeviceWatchService } from '../backend/watch/watch.service';

const T = ResourceFlowNodeType;
const [METER, RESOURCE] = [1, 4];
const COUNTER = '{{shelly.value}}';

type Shelly = Record<string, unknown>;

/** The host's flow engine over in-memory flow tables, with a node that records what reaches it. */
function createEngine() {
  const world: FakeFlowWorld = { initialNodes: [], nodesById: {}, edgesBySourceAndHandle: {} };
  const reached: { id: string; shelly: Shelly }[] = [];
  const service = <S>(value: unknown) => value as S;
  const executor = new ResourceFlowsExecutorService(
    createFakeFlowTriggerStore(world),
    new FlowLogRecorderService(),
    service({ subscribe: async () => undefined }),
    service({}),
    service({}),
    new EventEmitter2(),
    service({}),
    service({ getAll: async () => ({ resource: {}, global: {} }), getMany: async () => ({}) }),
    service({ time: (_name: string, run: () => unknown) => run() }),
    service({
      timeFlow: (_type: string, run: () => unknown) => run(),
      timeNode: (_node: string, run: () => unknown) => run(),
    }),
    service({}),
    service({}),
  );
  executor.attachMetering({ report: async () => undefined } as never);
  registerPluginFlowNodes('recorder', [
    {
      type: 'plugin.recorder.reached',
      label: 'Recorder',
      configSchema: {},
      inputs: ['input'],
      outputs: ['output'],
      execute: async (node, input) => {
        reached.push({ id: node.id, shelly: (input as { shelly: Shelly }).shelly });
        return { payload: input };
      },
    },
  ]);
  return {
    executor,
    nodes: world.initialNodes,
    at: (id: string) => reached.filter((entry) => entry.id === id).map((entry) => entry.shelly),
    node(id: string, type: string, data: object = {}) {
      const node = { id, type, data, resourceId: RESOURCE, flowId: null, position: { x: 0, y: 0 } };
      world.initialNodes.push(node as unknown as FakeFlowNode);
      world.nodesById[id] = node as unknown as FakeFlowNode;
    },
    edge(source: string, target: string, handle = 'output') {
      (world.edgesBySourceAndHandle[`${source}|${handle}`] ??= []).push({ source, target });
    },
    /** One metering operation as the metering service runs it, with what the flow reported for it. */
    async meter(kind: MeteringRunContext['kind']): Promise<MeteringReport[]> {
      const reports: MeteringReport[] = [];
      const metering: MeteringRunContext = {
        meterId: METER,
        operationId: `op-${kind}`,
        kind,
        complete: async (report) => void reports.push(report),
      };
      const trigger = kind === 'start' ? T.INPUT_METERING_START : T.INPUT_METERING_COLLECT;
      await executor.runFlow(RESOURCE, trigger, { metering: { meterId: METER, kind } }, undefined, { metering });
      return reports;
    },
  };
}

describe('Shelly nodes in resource flows', () => {
  const engine = createEngine();
  const realFetch = global.fetch;
  let app: INestApplication;
  let fake: FakeShelly;
  let deviceId: number;

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    fake = await FakeShelly.start();
    fake.status = { 'switch:0': { output: false, apower: 5, aenergy: { total: 1_000_500 } } };
    global.fetch = fetchVia({ '192.0.2.7': fake });
    const context = {
      storage: createInMemoryPluginStorage(shellyStorage).storage,
      logger: { debug: jest.fn(), log: jest.fn(), warn: jest.fn(), error: jest.fn() },
      secrets: { encrypt: (text: string) => `enc(${text})`, decrypt: (text: string) => text.slice(4, -1) },
      liveUpdates: { register: () => undefined },
      hostData: {
        flows: { findNodes: async ({ type }: { type: string }) => engine.nodes.filter((node) => node.type === type) },
      },
      flows: {
        trigger: (type: string, matches: never, payload: object) =>
          engine.executor.triggerPluginFlows('shelly', type, matches, payload),
      },
    } as unknown as PluginContext;
    const definitions = plugin.flowNodes as (context: PluginContext) => PluginFlowNodeDefinition[];
    registerPluginFlowNodes('shelly', definitions(context));
    const moduleRef = await Test.createTestingModule({ imports: [HostModule, plugin.register(context)] }).compile();
    app = moduleRef.createNestApplication();
    app.get(ShellyDeviceWatchService).rpcUrl = () => fake.rpcUrl;
    await app.init();
    const device = await app.get(DeviceRegistryService).create({
      name: 'Plug',
      ipAddress: '192.0.2.7',
      generation: 2,
      model: null,
      authState: 'none',
      lastProbeAt: null,
      lastProbeError: null,
    });
    deviceId = device.id;
  });
  afterAll(async () => {
    await app.close();
    await fake.stop();
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  it('meters a session from the energy counter with nothing but {{shelly.value}}, and never 0 while it is offline', async () => {
    const energy = { deviceId, component: { kind: 'switch', id: 0 }, value: 'energy' };
    engine.node('start', T.INPUT_METERING_START, { meterId: METER, timeoutSeconds: 30 });
    engine.node('read-start', 'plugin.shelly.read-state', energy);
    engine.node('ready', T.OUTPUT_METERING_READY, { meterId: METER, baselineValue: COUNTER });
    engine.node('collect', T.INPUT_METERING_COLLECT, { meterId: METER, timeoutSeconds: 30 });
    engine.node('read-collect', 'plugin.shelly.read-state', energy);
    engine.node('report', T.OUTPUT_METERING_REPORT, { meterId: METER, mode: 'total', value: COUNTER });
    engine.edge('start', 'read-start');
    engine.edge('read-start', 'ready');
    engine.edge('collect', 'read-collect');
    engine.edge('read-collect', 'report');

    expect(await engine.meter('start')).toEqual([
      expect.objectContaining({ kind: 'ready', baseline: { value: '1000.5' } }),
    ]);
    fake.status = { 'switch:0': { output: true, apower: 5, aenergy: { total: 1_002_845.678 } } };
    expect(await engine.meter('final')).toEqual([
      expect.objectContaining({ kind: 'reading', mode: 'total', value: '1002.845678' }),
    ]);

    // Offline: the unavailable output leads nowhere, so nothing is reported.
    global.fetch = fetchVia({});
    expect(await engine.meter('final')).toEqual([]);
    global.fetch = realFetch;
    global.fetch = fetchVia({ '192.0.2.7': fake });
    // Reading never opened a connection: only a state changed node does.
    expect(fake.connections).toBe(0);
  });

  it('starts a flow once when the power rises above a limit', async () => {
    const power = { deviceId, component: { kind: 'switch', id: 0 }, value: 'power' };
    engine.node('running', 'plugin.shelly.state-changed', { ...power, startWhen: 'above', limit: 100 });
    engine.node('reached', 'plugin.recorder.reached');
    engine.edge('running', 'reached');
    await app.get(ShellyFlowTriggerService).refresh();
    await until(() => app.get(ShellyDeviceWatchService).latest(deviceId), 'the baseline');

    fake.notify({ 'switch:0': { apower: 1500 } });
    fake.notify({ 'switch:0': { apower: 1600 } });
    await until(() => engine.at('reached').length === 1, 'the flow');
    fake.notify({ 'switch:0': { apower: 10 } });
    fake.notify({ 'switch:0': { apower: 1700 } });
    await until(() => engine.at('reached').length === 2, 'the second crossing');
    expect(engine.at('reached')).toMatchObject([
      { previousValue: 5, value: 1500, unit: 'W', deviceName: 'Plug', observation: 'live' },
      { previousValue: 10, value: 1700 },
    ]);
  });
});
