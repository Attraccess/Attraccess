// The Matter flow nodes in resource flows, end to end (ATT-1010): the real sidecar and matter.js controller with a
// virtual metering plug, the plugin in a Nest host, and the host's own flow engine with its meter nodes over in-memory
// flow tables. A session is metered from the plug's lifetime counter, and its power starts and holds up flows.
import { ResourceFlowNodeType } from '@attraccess/application-models';
import type { PluginContext, PluginFlowNodeDefinition } from '@attraccess/plugins-backend-sdk';
import { Logger } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { freeUdpPort } from '../../../matter-sidecar/src/testing/ports';
import { startVirtualPowerMeter, type VirtualPowerMeter } from '../../../matter-sidecar/src/testing/virtual-devices';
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
import plugin from '../backend/plugin';
import { MatterDeviceWatchService } from '../backend/flow/device-watch.service';
import { MatterFlowTriggerService } from '../backend/flow/trigger.service';
import {
  Cleanup,
  commissioned,
  loopbackMdns,
  reachable,
  TEST_PAA,
  until,
  type Stack,
} from './commissioning.test-utils';

const T = ResourceFlowNodeType;
const METER = 1;
const [RESOURCE, OTHER_RESOURCE] = [4, 5];
const COUNTER = '{{matter.value}}';

type Matter = Record<string, unknown>;

/** The host's flow engine over in-memory flow tables, with a node that records what reaches it. */
function createEngine() {
  const world: FakeFlowWorld = { initialNodes: [], nodesById: {}, edgesBySourceAndHandle: {} };
  const reached: { id: string; matter: Matter }[] = [];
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
        reached.push({ id: node.id, matter: (input as { matter: Matter }).matter });
        return { payload: input };
      },
    },
  ]);
  return {
    executor,
    reached,
    at: (id: string) => reached.filter((entry) => entry.id === id).map((entry) => entry.matter),
    node(id: string, type: string, data: object = {}, resourceId = RESOURCE) {
      const node = { id, type, data, resourceId, flowId: null, position: { x: 0, y: 0 } } as unknown as FakeFlowNode;
      world.initialNodes.push(node);
      world.nodesById[id] = node;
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

describe('Matter nodes in resource flows', () => {
  const mdns = loopbackMdns();
  const cleanup = new Cleanup();
  const engine = createEngine();
  let stack: Stack;
  let plug: VirtualPowerMeter;
  let part: { nodeId: string; endpointId: number };

  beforeAll(async () => {
    for (const level of ['debug', 'log', 'warn'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    mdns.start();
    plug = await startVirtualPowerMeter(cleanup.tmp(), await freeUdpPort());
    cleanup.add(() => plug.stop());
    await plug.measure(5_000, 1_000_500_000);
    const flows: PluginContext['flows'] = {
      trigger: (type, matches, payload) => engine.executor.triggerPluginFlows('matter', type, matches, payload),
    } as PluginContext['flows'];
    stack = await cleanup.stack({ tuning: TEST_PAA }, { flows });
    const definitions = plugin.flowNodes as (context: PluginContext) => PluginFlowNodeDefinition[];
    registerPluginFlowNodes('matter', definitions(stack.host.context));
    const { nodeId } = await commissioned(stack, plug.codes.manual11);
    await reachable(stack, nodeId);
    part = { nodeId, endpointId: 1 };
  }, 240_000);
  afterAll(async () => {
    await cleanup.all();
    mdns.stop();
    jest.restoreAllMocks();
  }, 60_000);

  it('meters a session from the lifetime counter of the plug, with nothing but {{matter.value}}', async () => {
    const energy = { ...part, value: 'electricalEnergy.importedCumulative', readFrom: 'device' };
    engine.node('start', T.INPUT_METERING_START, { meterId: METER, timeoutSeconds: 30 });
    engine.node('read-start', 'plugin.matter.read-state', energy);
    engine.node('ready', T.OUTPUT_METERING_READY, { meterId: METER, baselineValue: COUNTER });
    engine.node('collect', T.INPUT_METERING_COLLECT, { meterId: METER, timeoutSeconds: 30 });
    engine.node('read-collect', 'plugin.matter.read-state', energy);
    engine.node('report', T.OUTPUT_METERING_REPORT, { meterId: METER, mode: 'total', value: COUNTER });
    engine.edge('start', 'read-start');
    engine.edge('read-start', 'ready');
    engine.edge('collect', 'read-collect');
    engine.edge('read-collect', 'report');

    expect(await engine.meter('start')).toEqual([
      expect.objectContaining({ kind: 'ready', baseline: { value: '1000.5' } }),
    ]);
    // The session uses 2.345678 kWh, read before any report of it could have arrived.
    await plug.measure(5_000, 1_002_845_678);
    const readings = await Promise.all([engine.meter('interim'), engine.meter('final')]);
    for (const reports of readings) {
      expect(reports).toEqual([expect.objectContaining({ kind: 'reading', mode: 'total', value: '1002.845678' })]);
    }
  }, 120_000);

  it('starts the flows of two resources once per crossing, also while a wait holds one up', async () => {
    const power = { ...part, value: 'electricalPower.activePower' };
    const running = { ...power, startWhen: 'above', limit: 100, hysteresis: 10 };
    engine.node('running', 'plugin.matter.state-changed', running);
    engine.node('reached-running', 'plugin.recorder.reached');
    engine.edge('running', 'reached-running');
    engine.node('other', 'plugin.matter.state-changed', running, OTHER_RESOURCE);
    engine.node('wait', 'plugin.matter.wait-for-state', { ...power, condition: 'below', limit: 20 }, OTHER_RESOURCE);
    engine.node('reached-idle', 'plugin.recorder.reached', {}, OTHER_RESOURCE);
    engine.edge('other', 'wait');
    engine.edge('wait', 'reached-idle');
    const watch = stack.host.app.get(MatterDeviceWatchService);
    await until(() => watch.model(part.nodeId), 30_000, 'the plug to be watched');

    const measure = async (milliwatts: number) => {
      await plug.measure(milliwatts, 1_002_845_678);
      await until(
        () => watch.model(part.nodeId)?.reading(1, power.value)?.value === milliwatts / 1000,
        30_000,
        `${milliwatts} mW to be reported`,
      );
    };
    await measure(1_500_000);
    await until(() => engine.at('reached-running').length === 1, 10_000, 'the running flow');
    // Not back past the hysteresis: the same crossing.
    await measure(95_000);
    await measure(1_400_000);
    expect(engine.at('reached-idle')).toEqual([]);
    await measure(10_000);
    await until(() => engine.at('reached-idle').length === 1, 10_000, 'the wait to end');
    await measure(1_600_000);
    await until(() => engine.at('reached-running').length === 2, 10_000, 'the second crossing');

    expect(engine.at('reached-running')).toMatchObject([
      { value: 1500, unit: 'W', deviceName: 'Virtual power meter', observation: 'live', available: true },
      { value: 1600 },
    ]);
    expect(engine.at('reached-idle')).toMatchObject([{ value: 10, outcome: 'matched' }]);
  }, 180_000);

  it('says so when the plug is gone: one start of the health flow, and no reading instead of an old one', async () => {
    engine.node('gone', 'plugin.matter.health-changed', {
      nodeId: part.nodeId,
      startWhen: 'becomes',
      states: ['unreachable'],
    });
    engine.node('read-gone', 'plugin.matter.read-state', { ...part, value: 'electricalEnergy.importedCumulative' });
    engine.node('reached-gone', 'plugin.recorder.reached');
    engine.edge('gone', 'read-gone');
    engine.edge('read-gone', 'reached-gone', 'unavailable');
    const triggers = stack.host.app.get(MatterFlowTriggerService);
    await triggers.refresh();

    await plug.stop();
    await until(() => engine.at('reached-gone').length > 0, 180_000, 'the plug to be unreachable');
    expect(engine.at('reached-gone')).toMatchObject([
      { available: false, value: null, lastKnown: { value: 1002.845678 }, source: 'device_read' },
    ]);
    // The unavailable output is not connected in the metering branch: nothing is reported, and nothing is made up.
    expect(await engine.meter('final')).toEqual([]);
  }, 240_000);
});
