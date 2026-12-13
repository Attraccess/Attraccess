import { ResourceFlowNodeType, type FlowNodeRecord } from '@attraccess/application-models';

import { quiet } from '../../../devices/testing/device-flow-rig.test-fixture';

import { registerPluginFlowNodes } from '../../../plugin-system/flows/node-registry';

import type { FakeFlowEdge } from './fixtures/fake-flow-trigger-store.test-fixture';

import { createNode } from './fixtures/node.test-fixture';

import { resetTestFixture } from './fixtures/setup.test-fixture';

import type { FlowExecutionTestScope } from './fixtures/flow-test-scope.test-fixture';

const CONTROL = ResourceFlowNodeType.OUTPUT_DEVICE_CONTROL;
const READ = ResourceFlowNodeType.PROCESSING_DEVICE_READ_STATE;
const WAIT = ResourceFlowNodeType.PROCESSING_DEVICE_WAIT;
const SET_PAYLOAD = ResourceFlowNodeType.PROCESSING_SET_PAYLOAD;

/** Which handle each edge leaves on; `null` is an older edge saved without a handle. */
type Wiring = Record<string, Array<[handle: string | null, target: string]>>;

// A node that succeeds continues only on its default output: never on `failure` or another named branch.
describe('output handle routing', () => {
  const scope = { createNode, errorShapeIndex: 0 } as FlowExecutionTestScope;

  beforeEach(() => {
    resetTestFixture(scope);
  });

  afterEach(() => {
    // The engine always names the handle it continues on; the store never sees `undefined`.
    for (const [, handle] of scope.flowStore.findOutgoingEdges.mock.calls) {
      expect(typeof handle).toBe('string');
    }
  });

  function build(nodes: FlowNodeRecord[], wiring: Wiring) {
    scope.initialNodes = [nodes[0]];
    scope.nodesById = Object.fromEntries(nodes.map((node) => [node.id, node]));
    const edges: Record<string, FakeFlowEdge[]> = {};
    for (const [source, outgoing] of Object.entries(wiring)) {
      for (const [handle, target] of outgoing) {
        const key = `${source}|${handle ?? ''}`;
        edges[key] = [...(edges[key] ?? []), { source, target, sourceHandle: handle }];
      }
    }
    scope.edgesBySourceAndHandle = edges;
  }

  /** The nodes the engine walked to, once per followed edge. */
  const visited = () => scope.flowStore.findNodeOnCanvasOf.mock.calls.map(([, nodeId]) => nodeId);

  const trigger = () => createNode({ id: 'trigger' });
  const recorder = (id: string) => createNode({ id, type: SET_PAYLOAD, data: { entries: [] } });
  const plug = { provider: 'fake', deviceId: 'plug' };
  const control = (failureBehavior: string) =>
    createNode({ id: 'control', type: CONTROL, data: { ...plug, parts: ['main'], action: 'on', failureBehavior } });

  it('continues a successful device action on output only, with older null-handle edges as output', async () => {
    build([trigger(), control('failure-output'), recorder('ok'), recorder('legacy'), recorder('bad')], {
      trigger: [[null, 'control']],
      control: [
        ['output', 'ok'],
        [null, 'legacy'],
        ['failure', 'bad'],
      ],
    });

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

    expect(visited().sort()).toEqual(['control', 'legacy', 'ok']);
    expect(scope.flowStore.findOutgoingEdges).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'control' }),
      'output',
      undefined,
    );
  });

  it.each([
    ['output', 5],
    ['timeout', 1],
  ])('continues a device wait on %s only', async (handle, timeout) => {
    const wait = createNode({
      id: 'wait',
      type: WAIT,
      data: {
        ...plug,
        part: 'input:0',
        waitFor: 'event',
        event: 'pressed',
        timeout,
        failureBehavior: 'failure-output',
      },
    });
    const branches = ['output', 'timeout', 'unavailable', 'failure'];
    build([trigger(), wait, ...branches.map(recorder)], {
      trigger: [['output', 'wait']],
      wait: branches.map((branch) => [branch, branch]),
    });

    const run = scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});
    await quiet();
    if (handle === 'output') scope.fakeDevice.event();
    await run;

    expect(visited()).toEqual(['wait', handle]);
  });

  it('routes a failure-output failure only to the failure edges, with the flow error', async () => {
    build([trigger(), control('failure-output'), recorder('ok'), recorder('legacy'), recorder('bad')], {
      trigger: [[null, 'control']],
      control: [
        ['output', 'ok'],
        [null, 'legacy'],
        ['failure', 'bad'],
      ],
    });
    scope.fakeDevice.answer = async () => ({ outcome: 'unreachable' });

    const results = await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

    expect(visited().sort()).toEqual(['bad', 'control']);
    expect(results).toEqual([
      expect.objectContaining({ flowError: expect.objectContaining({ kind: 'transport-dispatch' }) }),
    ]);
  });

  it('continues a log-and-continue failure on output and null-handle edges, never on failure', async () => {
    build([trigger(), control('log-and-continue'), recorder('ok'), recorder('legacy'), recorder('bad')], {
      trigger: [[null, 'control']],
      control: [
        ['output', 'ok'],
        [null, 'legacy'],
        ['failure', 'bad'],
      ],
    });
    scope.fakeDevice.answer = async () => ({ outcome: 'unreachable' });

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, {});

    expect(visited().sort()).toEqual(['control', 'legacy', 'ok']);
  });

  it('follows null-handle edges of a plugin trigger, which names the output handle', async () => {
    const type = 'plugin.routing.trigger';
    registerPluginFlowNodes('routing', [
      { type, label: 'Trigger', configSchema: {}, inputs: [], outputs: ['output'], isInput: true },
    ]);
    build(
      [createNode({ id: 'plugin-trigger', type: type as ResourceFlowNodeType }), recorder('legacy'), recorder('ok')],
      {
        'plugin-trigger': [
          [null, 'legacy'],
          ['output', 'ok'],
        ],
      },
    );

    await scope.service.runFlow(1, type as ResourceFlowNodeType, {});

    expect(visited().sort()).toEqual(['legacy', 'ok']);
  });

  it('follows only the branch an If node names', async () => {
    const decide = createNode({
      id: 'if',
      type: ResourceFlowNodeType.PROCESSING_IF,
      data: { path: 'on', comparisonOperator: '=', comparisonValue: 'true' },
    });
    build([trigger(), decide, recorder('yes'), recorder('no'), recorder('legacy'), recorder('default')], {
      trigger: [['output', 'if']],
      if: [
        ['output-true', 'yes'],
        ['output-false', 'no'],
        [null, 'legacy'],
        ['output', 'default'],
      ],
    });

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_BUTTON, { on: true });

    expect(visited().sort()).toEqual(['if', 'yes']);
  });

  // A failed action or reading falls back to a baseline of 0, which must not win on success.
  it('answers a metering start once with the real reading when action and reading succeed', async () => {
    const start = createNode({ id: 'start', type: ResourceFlowNodeType.INPUT_METERING_START, data: { meterId: 1 } });
    const read = createNode({
      id: 'read',
      type: READ,
      data: { ...plug, part: 'main', state: 'energy', label: 'meter', failureBehavior: 'failure-output' },
    });
    const fallback = createNode({
      id: 'fallback',
      type: SET_PAYLOAD,
      data: { entries: [{ key: 'meter.value', value: '0' }] },
    });
    const ready = createNode({
      id: 'ready',
      type: ResourceFlowNodeType.OUTPUT_METERING_READY,
      data: { meterId: 1, baselineValue: '{{meter.value}}' },
    });
    build([start, control('failure-output'), read, fallback, ready], {
      start: [['output', 'control']],
      control: [
        ['output', 'read'],
        ['failure', 'fallback'],
      ],
      read: [
        ['output', 'ready'],
        ['unavailable', 'fallback'],
        ['failure', 'fallback'],
      ],
      fallback: [['output', 'ready']],
    });
    const complete = jest.fn().mockResolvedValue(undefined);
    scope.fakeDevice.set('energy', 12.5);

    await scope.service.runFlow(1, ResourceFlowNodeType.INPUT_METERING_START, {}, undefined, {
      metering: { meterId: 1, operationId: 'op-1', kind: 'start', complete },
    });

    expect(visited()).not.toContain('fallback');
    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete).toHaveBeenCalledWith({ kind: 'ready', baseline: { value: '12.5' }, source: undefined });
  });
});
