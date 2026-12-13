import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { Logger } from '@nestjs/common';
import { BROKER, CustomDeviceRig } from '../../../devices/custom/testing/custom-device-rig.test-fixture';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import type { MeteringReport, MeteringRunContext } from '../node-executors/node-executor.interface';
import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';
import { createFakeFlowTriggerStore, type FakeFlowEdge } from './fixtures/fake-flow-trigger-store.test-fixture';
import { ResourceFlowsExecutorService } from './resource-flows-executor.service';

const T = ResourceFlowNodeType;
const METER = 1;
const PLUG = 'workshop/printer-plug';

type FlowNode = Pick<FlowNodeRecord, 'id' | 'type' | 'data'>;
type FlowEdge = { source: string; target: string; sourceHandle: 'output' | 'failure' };

/** The real flow executor (dispatch, engine, node executors) over in-memory flow tables and the plug. */
function createExecutor(nodes: FlowNode[], edges: FlowEdge[], devices: DeviceFlowRig) {
  const records = nodes.map(
    (node) => ({ resourceId: 4, flowId: null, position: { x: 0, y: 0 }, ...node }) as unknown as FlowNodeRecord,
  );
  const edgesBySourceAndHandle: Record<string, FakeFlowEdge[]> = {};
  for (const edge of edges) {
    // A succeeding node continues on its output (`''` while results carry no handle), a failing one on `failure`.
    const keys = edge.sourceHandle === 'output' ? ['', 'output'] : ['failure'];
    for (const key of keys) (edgesBySourceAndHandle[`${edge.source}|${key}`] ??= []).push(edge);
  }
  const executor = new ResourceFlowsExecutorService(
    createFakeFlowTriggerStore({
      initialNodes: records,
      nodesById: Object.fromEntries(records.map((node) => [node.id, node])),
      edgesBySourceAndHandle,
    }),
    new FlowLogRecorderService(),
    {} as never,
    {} as never,
    {} as never,
    { getAll: async () => ({ resource: {}, global: {} }), getMany: async () => ({}) } as never,
    { time: (_name: string, run: () => unknown) => run() } as never,
    {
      timeFlow: (_t: string, run: () => unknown) => run(),
      timeNode: (_n: string, run: () => unknown) => run(),
    } as never,
    {} as never,
    devices as never,
  );
  executor.attachMetering({ report: jest.fn() } as never);
  return executor;
}

/** Runs one metering operation the way the metering service does and returns what the flow reported. */
async function runMetering(executor: ResourceFlowsExecutorService, kind: MeteringRunContext['kind']) {
  const reports: MeteringReport[] = [];
  const trigger = kind === 'start' ? T.INPUT_METERING_START : T.INPUT_METERING_COLLECT;
  const metering: MeteringRunContext = {
    meterId: METER,
    operationId: `op-${kind}`,
    kind,
    complete: async (report) => {
      reports.push(report);
    },
  };
  const run = executor.runFlow(
    4,
    trigger,
    { metering: { meterId: METER, kind, operationId: metering.operationId } },
    undefined,
    { metering },
  );
  return { run, reports };
}

const total = '{{device.data.payload.StatusSNS.ENERGY.Total}}';

/** Asking the plug for its counter: the action waits for the reply itself. */
const askPlug = (id: string, deviceId: string) => ({
  id,
  type: T.OUTPUT_DEVICE_CONTROL,
  data: { provider: 'custom', deviceId, parts: ['main'], action: 'ask', failureBehavior: 'fail-flow' },
});

/** A resource flow that meters a Tasmota plug: read the counter at the start and on every collection. */
const plugMeterFlow = (deviceId: string) => ({
  nodes: [
    { id: 'start', type: T.INPUT_METERING_START, data: { meterId: METER, timeoutSeconds: 30 } },
    askPlug('ask-start', deviceId),
    {
      id: 'ready',
      type: T.OUTPUT_METERING_READY,
      data: { meterId: METER, source: 'Tasmota', baselineValue: total },
    },
    {
      id: 'collect',
      type: T.INPUT_METERING_COLLECT,
      data: { meterId: METER, timeoutSeconds: 30, finalAttempts: 3, finalRetryDelaySeconds: 5 },
    },
    askPlug('ask-collect', deviceId),
    {
      id: 'report',
      type: T.OUTPUT_METERING_REPORT,
      data: { meterId: METER, source: 'Tasmota', mode: 'total', value: total },
    },
  ] as FlowNode[],
  edges: [
    { source: 'start', target: 'ask-start', sourceHandle: 'output' },
    { source: 'ask-start', target: 'ready', sourceHandle: 'output' },
    { source: 'collect', target: 'ask-collect', sourceHandle: 'output' },
    { source: 'ask-collect', target: 'report', sourceHandle: 'output' },
  ] as FlowEdge[],
});

/** A self-defined Tasmota plug (default topic layout `<topic>/<prefix>/<command>`) that is asked for its readings. */
const TASMOTA_PLUG = {
  connections: [{ id: 'broker', kind: 'mqtt' as const, serverId: BROKER }],
  actions: [
    {
      key: 'ask',
      name: 'Ask for the readings',
      request: {
        kind: 'mqtt' as const,
        connectionId: 'broker',
        topic: `${PLUG}/cmnd/Status`,
        payload: '10',
        qos: 1,
        reply: { topic: `${PLUG}/stat/STATUS10`, timeoutSeconds: 1 },
      },
    },
  ],
};

describe('metering a Tasmota plug over MQTT (flows as customers build them)', () => {
  let custom: CustomDeviceRig;
  let devices: DeviceFlowRig;
  let executor: ResourceFlowsExecutorService;
  let plug: { total: number; online: boolean };

  beforeEach(async () => {
    for (const level of ['debug', 'log', 'warn', 'error'] as const)
      jest.spyOn(Logger.prototype, level).mockImplementation(() => undefined);
    plug = { total: 1234.567, online: true };
    custom = new CustomDeviceRig();
    devices = new DeviceFlowRig();
    devices.offer('custom', custom.provider);
    // Like a real plug it answers at once: the reply is delivered while the publish of the command is still in flight.
    custom.broker.onPublish = ({ topic, payload }) => {
      if (plug.online && topic === `${PLUG}/cmnd/Status` && payload === '10') answer();
    };
    const { nodes, edges } = plugMeterFlow(await custom.add(TASMOTA_PLUG));
    executor = createExecutor(nodes, edges, devices);
  });

  afterEach(async () => {
    await devices.stop();
    custom.stop();
    jest.restoreAllMocks();
  });

  const answer = () =>
    custom.broker.send(BROKER, `${PLUG}/stat/STATUS10`, {
      StatusSNS: { Time: '2026-11-26T22:00:00', ENERGY: { Total: plug.total, Power: 120 } },
    });

  it('starts the meter at the counter the plug reports', async () => {
    const { run, reports } = await runMetering(executor, 'start');
    await run;

    expect(reports).toEqual([{ kind: 'ready', baseline: { value: '1234.567' }, source: 'Tasmota' }]);
    // The reply topic is only held for the request.
    expect(custom.broker.filters(BROKER)).toEqual([]);
  });

  it.each(['interim', 'final'] as const)('reports the counter on an %s collection', async (kind) => {
    plug.total = 1236.04;
    const { run, reports } = await runMetering(executor, kind);
    await run;

    expect(reports).toEqual([{ kind: 'reading', mode: 'total', value: '1236.04', source: 'Tasmota' }]);
  });

  it('reports exactly once per collection, also when collections follow each other', async () => {
    const all: MeteringReport[] = [];
    for (const value of [1234.6, 1234.7, 1234.8]) {
      plug.total = value;
      const { run, reports } = await runMetering(executor, 'interim');
      await run;
      all.push(...reports);
    }

    expect(all.map((report) => report.kind === 'reading' && report.value)).toEqual(['1234.6', '1234.7', '1234.8']);
  });

  it('gives overlapping collections of one plug each their own reading', async () => {
    // The plug's counter moves between two requests; each collection must get the answer to its own request.
    custom.broker.onPublish = () => {
      plug.total = Number((plug.total + 0.1).toFixed(3));
      answer();
    };

    const [interim, final] = await Promise.all([runMetering(executor, 'interim'), runMetering(executor, 'final')]);
    await Promise.all([interim.run, final.run]);

    expect([...interim.reports, ...final.reports]).toEqual([
      { kind: 'reading', mode: 'total', value: '1234.667', source: 'Tasmota' },
      { kind: 'reading', mode: 'total', value: '1234.767', source: 'Tasmota' },
    ]);
  });

  it('fails the start without reporting when the plug does not answer', async () => {
    plug.online = false;
    const { run, reports } = await runMetering(executor, 'start');

    await expect(run).rejects.toThrow(
      'did not confirm the action; it may have done it: The device did not reply in time',
    );
    // No made-up baseline: the start fails and the metering service retries or reports it.
    expect(reports).toEqual([]);
    expect(custom.broker.filters(BROKER)).toEqual([]);
  });
});
