import { ResourceFlowNodeType as T, type FlowNodeRecord } from '@attraccess/application-models';
import { DeviceFlowRig, eventually, quiet } from '../../../devices/testing/device-flow-rig.test-fixture';
import { FakeDeviceProvider } from '../../../devices/testing/fake-device-provider.test-fixture';
import { ExternalEffectFailureError } from '../errors/external-effect-failure.error';
import { flowRefusalBehind } from '../errors/flow-execution.error';
import { FlowLogRecorderService } from '../logs/flow-log-recorder.service';
import { createFakeFlowTriggerStore, type FakeFlowNode } from './fixtures/fake-flow-trigger-store.test-fixture';
import { ResourceFlowsExecutorService } from './resource-flows-executor.service';
import { noFlowEditLeases } from '../edit-session/no-edit-mode.test-fixture';

type Step = { type: T; data: object; after?: string };

const device = { provider: 'fake', deviceId: 'plug' };
const power = { ...device, part: 'main', state: 'power' };
const on = { ...device, parts: ['main'], action: 'on' };

describe('device nodes in a flow run', () => {
  let fake: FakeDeviceProvider;
  let rig: DeviceFlowRig;

  beforeEach(() => {
    fake = new FakeDeviceProvider();
    rig = new DeviceFlowRig();
    rig.offer('fake', fake);
  });

  afterEach(() => rig.stop());

  /** Runs the nodes one after the other, each on the named output of the one before. */
  async function runWith(given: object, ...steps: Step[]) {
    const nodes = [{ type: T.INPUT_DEVICE_EVENT, data: {}, after: undefined }, ...steps].map(
      ({ type, data }, index) =>
        ({ id: `n${index}`, type, data, resourceId: null, flowId: 1 }) as unknown as FakeFlowNode,
    );
    const edgesBySourceAndHandle = Object.fromEntries(
      steps.map(({ after }, index) => [
        `n${index}|${after ?? 'output'}`,
        [{ id: `e${index}`, source: `n${index}`, target: `n${index + 1}`, flowId: 1 }],
      ]),
    );
    const executor = new ResourceFlowsExecutorService(
      createFakeFlowTriggerStore({
        initialNodes: nodes,
        nodesById: Object.fromEntries(nodes.map((node) => [node.id, node])),
        edgesBySourceAndHandle,
      }),
      new FlowLogRecorderService(),
      {} as never,
      {} as never,
      {} as never,
      { getAll: async () => ({ flow: {}, resource: {}, global: {} }), getMany: async () => ({}) } as never,
      { time: (_name: string, work: () => unknown) => work() } as never,
      {
        timeFlow: (_t: string, work: () => unknown) => work(),
        timeNode: (_n: string, work: () => unknown) => work(),
      } as never,
      {} as never,
      rig as never,
      noFlowEditLeases(),
    );
    const [result] = (await executor.startFlow(nodes[0] as FlowNodeRecord, {
      payload: { order: 7, device: { value: 'from an earlier node' }, ...given },
    })) as { payload: object }[];
    return result.payload;
  }
  const run = (...steps: Step[]) => runWith({}, ...steps);

  it('gives every node its own label and leaves the rest of the data alone', async () => {
    fake.set('power', 50);
    const result = await run(
      { type: T.PROCESSING_DEVICE_READ_STATE, data: { ...power, label: 'meter' } },
      {
        type: T.OUTPUT_DEVICE_CONTROL,
        data: { ...device, parts: ['main'], action: 'dim', arg_level: '{{meter.value}}' },
      },
    );
    expect(result).toMatchObject({ order: 7, meter: { value: 50 }, device: { outcome: 'confirmed' } });
    expect(fake.executed[0].arguments).toEqual({ level: 50 });
  });

  it('continues at unavailable and at timeout', async () => {
    const result = await run(
      { type: T.PROCESSING_DEVICE_READ_STATE, data: power },
      { type: T.PROCESSING_DEVICE_WAIT, data: { ...power, limit: 5, timeout: 1, label: 'wait' }, after: 'unavailable' },
      { type: T.PROCESSING_WAIT, data: { duration: 0, unit: 'seconds' }, after: 'timeout' },
    );
    expect(result).toMatchObject({ device: { available: false, value: null }, wait: { outcome: 'timeout' } });
  });

  it('fails the flow by default when the device did not do it', async () => {
    fake.answer = async () => ({ outcome: 'rejected' });
    await expect(run({ type: T.OUTPUT_DEVICE_CONTROL, data: on })).rejects.toThrow('rejected the action');
  });

  it('tells a template that cannot be filled in apart from a device that failed', async () => {
    const control = { ...device, parts: ['main'], action: 'dim', arg_level: '{{divide 1 0}}' };
    const mistake = await run({ type: T.OUTPUT_DEVICE_CONTROL, data: control }).catch((error: unknown) => error);
    expect(mistake).toBeInstanceOf(ExternalEffectFailureError);
    expect(flowRefusalBehind(mistake)?.message).toContain('cannot divide by zero');

    fake.answer = async () => ({ outcome: 'rejected' });
    const failure = await run({ type: T.OUTPUT_DEVICE_CONTROL, data: on }).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ExternalEffectFailureError);
    expect(flowRefusalBehind(failure)).toBeNull();
  });

  it.each([
    ['failure-output', 'failure'],
    ['log-and-continue', 'output'],
  ])('with %s says what happened and passes on no value of an earlier node', async (failureBehavior, after) => {
    fake.answer = async () => ({ outcome: 'unreachable', reason: 'offline' });
    const result = await run(
      { type: T.OUTPUT_DEVICE_CONTROL, data: { ...on, failureBehavior } },
      {
        type: T.PROCESSING_DEVICE_READ_STATE,
        data: { ...power, label: 'read', state: 'gone', failureBehavior },
        after,
      },
    );
    expect(result).toMatchObject({
      order: 7,
      device: { outcome: 'unreachable', reason: 'offline', data: null },
      read: { available: false, value: null },
      flowError: { kind: 'node-failure', message: expect.stringContaining('no longer has this state') },
    });
  });

  it('runs a flow once when the power crosses a limit', async () => {
    const trigger = rig.addNode(T.INPUT_DEVICE_STATE_CHANGED, {
      ...power,
      startWhen: 'above',
      limit: 100,
      hysteresis: 10,
    });
    const runs: Promise<object>[] = [];
    rig.run = ({ result }) => {
      const note = '{{start.value}} {{start.unit}}';
      const flow = runWith(
        { start: result },
        {
          type: T.OUTPUT_DEVICE_CONTROL,
          data: { ...device, parts: ['main'], action: 'dim', arg_level: '1', arg_note: note },
        },
      );
      runs.push(flow);
      return flow;
    };
    fake.set('power', 50);
    await rig.start();
    for (const value of [99, 120, 130, 95, 110]) fake.set('power', value);
    await eventually(() => expect(rig.startsOf(trigger)).toHaveLength(1));
    await quiet();
    await Promise.all(runs);

    expect(rig.startsOf(trigger)).toMatchObject([{ value: 120, previousValue: 99 }]);
    expect(fake.executed.map((request) => request.arguments)).toEqual([{ level: 1, note: '120 W' }]);
  });

  it('can count a timeout as a failure', async () => {
    await expect(
      run({ type: T.PROCESSING_DEVICE_WAIT, data: { ...power, limit: 5, timeout: 1, onTimeout: 'failure' } }),
    ).rejects.toThrow('What the node waits for did not happen in time');
  });
});
