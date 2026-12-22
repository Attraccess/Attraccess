import { BillingTransactionStatus, ResourceFlowNodeType } from '@attraccess/application-models';
import { ResourceFlowEdge, ResourceFlowNode } from '@attraccess/database-entities';
import { DeviceFlowRig } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { ResourceFlowsExecutorService } from '../../../resources/flows/execution/resource-flows-executor.service';
import { FlowLogRecorderService } from '../../../resources/flows/logs/flow-log-recorder.service';
import type { MeteringRunContext } from '../../../resources/flows/node-executors';
import { TEST_FLOW_ID } from '../../../test-utils/resource-flow.test-fixture';
import { TypeOrmFlowTriggerStore } from '../flows/typeorm-flow-trigger.store';
import { TypeOrmFlowEditLeaseStore } from '../flows/typeorm-flow-edit-lease.store';
import { createFlowDefinedMeteringFixture } from './fixtures/flow-defined-meters.test-fixture';
import { closeMeteringFixture, resetTestFixture } from './fixtures/setup.test-fixture';
import { createUsageLifecycleFixture } from './fixtures/usage-lifecycle.test-fixture';

jest.setTimeout(30_000);

const T = ResourceFlowNodeType;
const ENERGY = { provider: 'fake', deviceId: 'plug', part: 'main', state: 'energy', label: 'meter' };

/** The meter's flow on the canvas, with a reading of the plug between each trigger and its answer. */
async function saveDeviceMeterFlow({ source }: ReturnType<typeof createFlowDefinedMeteringFixture>) {
  const owner = { resourceId: 1, flowId: TEST_FLOW_ID };
  const node = (id: string, type: ResourceFlowNodeType, data: object) => ({
    id,
    type,
    data: { ...data } as Record<string, unknown>,
    position: { x: 0, y: 0 },
    ...owner,
  });
  const edge = (from: string, to: string) => ({
    id: `${from}-${to}`,
    source: from,
    sourceHandle: 'output',
    target: to,
    targetHandle: 'input',
    ...owner,
  });
  await source
    .getRepository(ResourceFlowNode)
    .save([
      node('start', T.INPUT_METERING_START, { meterId: 1 }),
      node('read-start', T.PROCESSING_DEVICE_READ_STATE, ENERGY),
      node('ready', T.OUTPUT_METERING_READY, { meterId: 1, baselineValue: '{{meter.value}}' }),
      node('collect', T.INPUT_METERING_COLLECT, { meterId: 1, finalAttempts: 1, finalRetryDelaySeconds: 0 }),
      node('read-collect', T.PROCESSING_DEVICE_READ_STATE, ENERGY),
      node('report', T.OUTPUT_METERING_REPORT, { meterId: 1, mode: 'total', value: '{{meter.value}}' }),
    ]);
  await source
    .getRepository(ResourceFlowEdge)
    .save([
      edge('start', 'read-start'),
      edge('read-start', 'ready'),
      edge('collect', 'read-collect'),
      edge('read-collect', 'report'),
    ]);
}

describe("billing a session from a device's energy counter", () => {
  const scope = createFlowDefinedMeteringFixture();
  const lifecycle = createUsageLifecycleFixture(scope);
  let plug: FakeDeviceProvider;
  let devices: DeviceFlowRig;

  beforeEach(async () => {
    await resetTestFixture(scope);
    plug = new FakeDeviceProvider();
    devices = new DeviceFlowRig();
    devices.offer('fake', plug);
    await saveDeviceMeterFlow(scope);
    const executor = new ResourceFlowsExecutorService(
      new TypeOrmFlowTriggerStore(scope.source, new TypeOrmFlowEditLeaseStore(scope.source)),
      new FlowLogRecorderService(),
      {} as never,
      {} as never,
      {} as never,
      { getAll: async () => ({ flow: {}, resource: {}, global: {} }) } as never,
      { time: (_name: string, run: () => unknown) => run() } as never,
      {
        timeFlow: (_type: string, run: () => unknown) => run(),
        timeNode: (_type: string, run: () => unknown) => run(),
      } as never,
      {} as never,
      devices as never,
      new TypeOrmFlowEditLeaseStore(scope.source),
    );
    executor.attachMetering(scope.metering);
    // The metering branches run on the real engine with the saved canvas.
    const runBranch = (type: ResourceFlowNodeType) => async (metering: unknown) => {
      await executor.runFlow(1, type, {}, undefined, { metering: metering as MeteringRunContext });
    };
    scope.onStart = runBranch(T.INPUT_METERING_START);
    scope.onCollect = runBranch(T.INPUT_METERING_COLLECT);
  });

  afterEach(async () => {
    await devices.stop();
    scope.usage?.onModuleDestroy();
    await closeMeteringFixture(scope);
    jest.restoreAllMocks();
  });

  it('charges only what the counter of the device grew by during the session', async () => {
    plug.set('energy', 1234.5);
    await lifecycle.start();
    plug.set('energy', 1236);
    const ended = await lifecycle.end();

    const { transaction, items } = await scope.items(ended.id);
    // 1.5 kWh at 0.30 each.
    expect(transaction).toMatchObject({ amount: -45, status: BillingTransactionStatus.Completed });
    expect(items).toMatchObject([{ name: 'Energy (kWh)', unitPrice: 45, meterQuantity: '1.5' }]);
  });

  it('starts no session when the device cannot say where its counter stands', async () => {
    plug.set('energy', 1234.5);
    plug.disconnect();
    await expect(lifecycle.start()).rejects.toThrow();
  });
});
