import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { FlowExecutionError } from '../errors/flow-execution.error';
import type { TransactionScope } from '../../../database/unit-of-work';
import type { NodeExecutor } from '../node-executors/node-executor.interface';
import type { FakeFlowEdge } from './fixtures/fake-flow-trigger-store.test-fixture';
import { createNode } from './fixtures/node.test-fixture';
import { resetTestFixture } from './fixtures/setup.test-fixture';
import type { FlowExecutionTestScope } from './fixtures/flow-test-scope.test-fixture';

jest.mock('axios');

const scope = {
  createNode,
  edgesBySourceAndHandle: {} as Record<string, FakeFlowEdge[]>,
} as unknown as FlowExecutionTestScope;

beforeEach(() => resetTestFixture(scope));

const STARTED = ResourceFlowNodeType.INPUT_RESOURCE_USAGE_STARTED;
const LINK_IN = ResourceFlowNodeType.LINK_IN;
const LINK_OUT = ResourceFlowNodeType.LINK_OUT;
const SET_VARIABLES = ResourceFlowNodeType.PROCESSING_SET_VARIABLES;
const SET_PAYLOAD = ResourceFlowNodeType.PROCESSING_SET_PAYLOAD;

type Node = Partial<FlowNodeRecord> & { flow?: { enabled: boolean; name?: string } };

describe('links between flows', () => {
  const node = (partial: Node) => scope.createNode(partial);
  const globalNode = (partial: Node) => node({ resourceId: null, flowId: 50, ...partial });
  const wire = (...nodes: FlowNodeRecord[]) => {
    scope.initialNodes = nodes;
    for (const each of nodes) scope.nodesById[each.id] = each;
  };
  const edge = (source: string, target: string) => {
    scope.edgesBySourceAndHandle[`${source}|output`] = [
      ...(scope.edgesBySourceAndHandle[`${source}|output`] ?? []),
      { source, target },
    ];
  };
  const sets = () => (scope.variablesService.set as jest.Mock).mock.calls;
  const send = (flowId: number, nodeId: string) => ({ flowId, nodeId });

  const trigger = (extra: Node = {}) => node({ id: 'start', type: STARTED, resourceId: 3, flowId: 31, ...extra });
  /** A flow whose receiver writes the flow variable `seen` with what it received. */
  const receiver = (id: string, name: string, extra: Node) => {
    const receive = node({ id, type: LINK_IN, data: { name }, ...extra });
    const write = node({
      id: `${id}-write`,
      type: SET_VARIABLES,
      data: { variables: [{ key: 'seen', value: '{{payload.who}}', scope: 'flow' }] },
      ...extra,
    });
    edge(id, write.id);
    return [receive, write];
  };

  it('continues a run in a second flow of the same resource with a copy of the payload', async () => {
    const start = trigger();
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { mode: 'fixed', targets: [send(32, 'in')] },
    });
    const change = node({
      id: 'change',
      type: SET_PAYLOAD,
      resourceId: 3,
      flowId: 32,
      data: { entries: [{ key: 'who', value: 'changed in the receiver' }] },
    });
    const [receive, write] = receiver('in', 'Power off', { resourceId: 3, flowId: 32 });
    wire(start, out, receive, write, change);
    edge('start', 'out');
    // The receiver changes its payload first; the sender's payload must not change with it.
    scope.edgesBySourceAndHandle['in|output'] = [
      { source: 'in', target: 'change' },
      { source: 'in', target: 'in-write' },
    ];

    await scope.service.runFlow(3, STARTED, { payload: { who: 'Ada' } });

    expect(sets()).toEqual([
      ['flow', { resourceId: null, flowId: 32 }, 'seen', 'Ada', { resourceId: 3, globalFlowId: null, flowId: 32 }],
    ]);
  });

  /** Spies on the executor of a node type; its calls hold the node, the live input object and the context. */
  const executorOf = (type: ResourceFlowNodeType) =>
    (scope.service as unknown as { nodeExecutors: Record<string, NodeExecutor> }).nodeExecutors[type];
  const spyOnExecutor = (type: ResourceFlowNodeType) => jest.spyOn(executorOf(type), 'execute');
  /** The transaction context a store lookup got: its third argument (the fake store's mocks declare two). */
  const contextOf = (call: readonly unknown[]) => call[2];
  const callsOf = (spy: ReturnType<typeof spyOnExecutor>, type: ResourceFlowNodeType) =>
    spy.mock.calls.filter(([called]) => called.type === type);

  it('gives every receiver its own deep copy of the payload: a nested change stays in its receiver', async () => {
    const start = trigger();
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { targets: [send(32, 'in-a'), send(33, 'in-b')] },
    });
    const receiveA = node({ id: 'in-a', type: LINK_IN, resourceId: 3, flowId: 32, data: { name: 'A' } });
    const receiveB = node({ id: 'in-b', type: LINK_IN, resourceId: 3, flowId: 33, data: { name: 'B' } });
    wire(start, out, receiveA, receiveB);
    edge('start', 'out');
    const sendSpy = spyOnExecutor(LINK_OUT);
    const receiveExecutor = executorOf(LINK_IN);
    const passthrough = receiveExecutor.execute.bind(receiveExecutor);
    // Receiver A changes a nested value of what it got in place.
    const receiveSpy = jest.spyOn(receiveExecutor, 'execute').mockImplementation(async (called, input, ctx) => {
      if (called.id === 'in-a') (input as { order: { items: Array<{ sku: string }> } }).order.items[0].sku = 'changed';
      return passthrough(called, input, ctx);
    });

    await scope.service.runFlow(3, STARTED, { who: 'Ada', order: { items: [{ sku: 'a' }] } });

    const [[, sent]] = callsOf(sendSpy, LINK_OUT) as unknown as Array<[FlowNodeRecord, { order: object }]>;
    const received = new Map(
      (callsOf(receiveSpy, LINK_IN) as unknown as Array<[FlowNodeRecord, { order: { items: object[] } }]>).map(
        ([called, input]) => [called.id, input],
      ),
    );
    const a = received.get('in-a');
    const b = received.get('in-b');
    expect(b?.order).toEqual({ items: [{ sku: 'a' }] });
    expect(sent.order).toEqual({ items: [{ sku: 'a' }] });
    expect(a?.order).toEqual({ items: [{ sku: 'changed' }] });
    for (const copy of [a, b]) {
      expect(copy?.order).not.toBe(sent.order);
      expect(copy?.order.items).not.toBe((sent.order as { items: object[] }).items);
    }
    expect(a?.order).not.toBe(b?.order);
  });

  it('runs the receivers in the transaction of the run: lookups and receiver nodes get the same object', async () => {
    const transaction: TransactionScope = { isOpen: true, afterCommit: () => undefined };
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(32, 'in')] } });
    wire(start, out, ...receiver('in', 'R', { resourceId: 3, flowId: 32 }));
    edge('start', 'out');
    const receiveSpy = spyOnExecutor(LINK_IN);
    const writeSpy = spyOnExecutor(SET_VARIABLES);

    await scope.service.runFlow(3, STARTED, { who: 'Ada' }, transaction);

    expect(scope.flowStore.findLinkReceiver).toHaveBeenCalledTimes(1);
    expect(contextOf(scope.flowStore.findLinkReceiver.mock.calls[0])).toBe(transaction);
    const [[, , receiveContext]] = callsOf(receiveSpy, LINK_IN);
    expect(receiveContext.transactionManager).toBe(transaction);
    const [[, , writeContext]] = callsOf(writeSpy, SET_VARIABLES);
    expect(writeContext.transactionManager).toBe(transaction);
    // The receiver's flow is walked in the same transaction too.
    const fromReceiver = scope.flowStore.findOutgoingEdges.mock.calls.filter(([from]) => from.id === 'in');
    expect(fromReceiver).toHaveLength(1);
    expect(contextOf(fromReceiver[0])).toBe(transaction);
    expect(sets()).toHaveLength(1);
  });

  it('looks receivers up by name in the transaction of the run', async () => {
    const transaction: TransactionScope = { isOpen: true, afterCommit: () => undefined };
    const start = globalNode({ id: 'g-start', type: STARTED });
    const out = globalNode({ id: 'g-out', type: LINK_OUT, data: { mode: 'byName', name: 'Power off' } });
    wire(start, out, ...receiver('a', 'Power off', { resourceId: 3, flowId: 32 }));
    edge('g-start', 'g-out');
    const receiveSpy = spyOnExecutor(LINK_IN);

    await scope.service.runFlow(3, STARTED, { who: 'Ada' }, transaction);

    expect(scope.flowStore.findLinkReceiversByName).toHaveBeenCalledWith(3, 'Power off', transaction);
    expect(contextOf(scope.flowStore.findLinkReceiversByName.mock.calls[0])).toBe(transaction);
    expect(callsOf(receiveSpy, LINK_IN)[0][2].transactionManager).toBe(transaction);
    expect(sets()).toHaveLength(1);
  });

  it('starts a receiver once even when the send node lists it twice', async () => {
    const start = trigger();
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { mode: 'fixed', targets: [send(32, 'in-a'), send(32, 'in-a')] },
    });
    wire(start, out, ...receiver('in-a', 'A', { resourceId: 3, flowId: 32 }));
    edge('start', 'out');

    await scope.service.runFlow(3, STARTED, { payload: { who: 'Ada' } });

    expect(sets()).toHaveLength(1);
  });

  it('runs every receiver of a fan-out', async () => {
    const start = trigger();
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { mode: 'fixed', targets: [send(32, 'in-a'), send(33, 'in-b')] },
    });
    wire(
      start,
      out,
      ...receiver('in-a', 'A', { resourceId: 3, flowId: 32 }),
      ...receiver('in-b', 'B', { resourceId: 3, flowId: 33 }),
    );
    edge('start', 'out');

    await scope.service.runFlow(3, STARTED, { payload: { who: 'Ada' } });

    expect(
      sets()
        .map(([, owner]) => owner.flowId)
        .sort(),
    ).toEqual([32, 33]);
  });

  it('logs the receiver under the flow it ran in, in the run of the sender', async () => {
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(32, 'in')] } });
    wire(start, out, ...receiver('in', 'R', { resourceId: 3, flowId: 32 }));
    edge('start', 'out');
    scope.flowLogs.keepAlive({ resourceId: 3 });

    await scope.service.runFlow(3, STARTED, { payload: { who: 'Ada' } });

    const { logs } = scope.flowLogs.getLogs({ resourceId: 3 });
    expect(new Set(logs.map((log) => log.flowRunId)).size).toBe(1);
    expect(logs.filter((log) => log.nodeId === 'in').every((log) => log.flowId === 32)).toBe(true);
    expect(logs.filter((log) => log.nodeId === 'out').every((log) => log.flowId === 31)).toBe(true);
    expect(logs.some((log) => log.nodeId === 'in-write')).toBe(true);
  });

  it('fails the run at the send node when a target flow is switched off, and runs none of the targets', async () => {
    const start = trigger();
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { targets: [send(32, 'in-on'), send(33, 'in-off')] },
    });
    wire(
      start,
      out,
      ...receiver('in-on', 'On', { resourceId: 3, flowId: 32 }),
      ...receiver('in-off', 'Off', { resourceId: 3, flowId: 33, flow: { enabled: false, name: 'Night mode' } }),
    );
    edge('start', 'out');
    scope.flowLogs.keepAlive({ resourceId: 3 });

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/"Night mode".*switched off/);

    expect(sets()).toEqual([]);
    const failed = scope.flowLogs.getLogs({ resourceId: 3 }).logs.find((log) => log.type === 'node.processing.failed');
    expect(failed).toMatchObject({ nodeId: 'out', flowId: 31 });
  });

  it.each([
    ['to one receiver', { targets: [send(32, 'gone')] }, {}, { flowId: 32, nodeId: 'gone' }],
    ['by name', { mode: 'byName', name: 'Power off' }, { resourceId: null }, { resourceId: 3, name: 'Power off' }],
  ])('says that the flow is stopped when it sends %s', async (_how, data, own, target) => {
    const start = trigger(own);
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data, ...own });
    wire(start, out);
    edge('start', 'out');
    scope.flowStore.findStoppedReceivers.mockResolvedValue(['Cooling']);

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(
      'Cannot send to "Cooling": the flow is stopped until it is repaired',
    );
    expect(scope.flowStore.findStoppedReceivers.mock.calls[0][0]).toMatchObject(target);
  });

  it('fails the run for a target that no longer exists', async () => {
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(32, 'gone')] } });
    wire(start, out);
    edge('start', 'out');

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(FlowExecutionError);
    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/does not exist any more/);
  });

  it('refuses to send from a resource flow to a flow of another resource', async () => {
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(41, 'in')] } });
    wire(start, out, ...receiver('in', 'R', { resourceId: 4, flowId: 41 }));
    edge('start', 'out');

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/another resource/);
    expect(sets()).toEqual([]);
  });

  it('fails a loop of flows sending to each other after 16 hops', async () => {
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(31, 'in')] } });
    const receive = node({ id: 'in', type: LINK_IN, resourceId: 3, flowId: 31, data: { name: 'Again' } });
    wire(start, out, receive);
    edge('start', 'out');
    edge('in', 'out');
    scope.flowLogs.keepAlive({ resourceId: 3 });

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/at most 16 links/);

    const started = scope.flowLogs
      .getLogs({ resourceId: 3 })
      .logs.filter((log) => log.nodeId === 'in' && log.type === 'node.processing.started');
    expect(started).toHaveLength(16);
  });

  it('fails a run whose links fan out over more receivers than allowed, however shallow', async () => {
    const start = trigger();
    // Both flows send to both receivers: depth stays small at first, the number of runs doubles with each hop.
    const out = node({
      id: 'out',
      type: LINK_OUT,
      resourceId: 3,
      flowId: 31,
      data: { targets: [send(31, 'in'), send(31, 'in2')] },
    });
    const receive = node({ id: 'in', type: LINK_IN, resourceId: 3, flowId: 31, data: { name: 'A' } });
    const receive2 = node({ id: 'in2', type: LINK_IN, resourceId: 3, flowId: 31, data: { name: 'B' } });
    wire(start, out, receive, receive2);
    edge('start', 'out');
    edge('in', 'out');
    edge('in2', 'out');

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/at most 256 receivers/);
  });

  describe('into and out of global flows', () => {
    it('lets a resource flow send to a global flow that then acts on the sending resource', async () => {
      const start = trigger();
      const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(50, 'g-in')] } });
      const receive = globalNode({ id: 'g-in', type: LINK_IN, data: { name: 'Global' } });
      const write = globalNode({
        id: 'g-write',
        type: SET_VARIABLES,
        data: { variables: [{ key: 'last', value: '{{resource.id}}', scope: 'resource' }] },
      });
      wire(start, out, receive, write);
      edge('start', 'out');
      edge('g-in', 'g-write');

      await scope.service.runFlow(3, STARTED, {});

      // The global node acts on resource 3 and writes the resource variable of resource 3.
      expect(sets()).toEqual([
        ['resource', { resourceId: 3, flowId: null }, 'last', 3, { resourceId: 3, globalFlowId: 50, flowId: 50 }],
      ]);
    });

    it('lets a global flow send to receivers by name in the flows of the run’s resource', async () => {
      const start = globalNode({ id: 'g-start', type: STARTED });
      const out = globalNode({ id: 'g-out', type: LINK_OUT, data: { mode: 'byName', name: 'Power off' } });
      wire(
        start,
        out,
        ...receiver('a', 'Power off', { resourceId: 3, flowId: 32 }),
        ...receiver('b', 'Power off', { resourceId: 3, flowId: 33 }),
        ...receiver('c', 'Other name', { resourceId: 3, flowId: 34 }),
        ...receiver('d', 'Power off', { resourceId: 4, flowId: 41 }),
      );
      edge('g-start', 'g-out');

      await scope.service.runFlow(3, STARTED, { payload: { who: 'Ada' } });

      expect(
        sets()
          .map(([, owner]) => owner.flowId)
          .sort(),
      ).toEqual([32, 33]);
    });

    it('ends a by-name send with a warning, not an error, when nobody has that name', async () => {
      const start = globalNode({ id: 'g-start', type: STARTED });
      const out = globalNode({ id: 'g-out', type: LINK_OUT, data: { mode: 'byName', name: 'Nobody' } });
      wire(start, out, ...receiver('a', 'Power off', { resourceId: 3, flowId: 32 }));
      edge('g-start', 'g-out');
      scope.flowLogs.keepAlive({ resourceId: null });

      await expect(scope.service.runFlow(3, STARTED, {})).resolves.toBeDefined();

      const logs = scope.flowLogs.getLogs({ resourceId: null }).logs;
      expect(logs.find((log) => log.type === 'node.warning')).toMatchObject({ nodeId: 'g-out', flowId: 50 });
      expect(logs.some((log) => log.type === 'node.processing.failed')).toBe(false);
    });

    it('fails a by-name send when a matching receiver is in a switched-off flow', async () => {
      const start = globalNode({ id: 'g-start', type: STARTED });
      const out = globalNode({ id: 'g-out', type: LINK_OUT, data: { mode: 'byName', name: 'Power off' } });
      wire(
        start,
        out,
        ...receiver('a', 'Power off', { resourceId: 3, flowId: 32, flow: { enabled: false, name: 'Night mode' } }),
      );
      edge('g-start', 'g-out');

      await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/switched off/);
    });

    it('fails a by-name send in a run without a resource', async () => {
      const out = globalNode({ id: 'g-out', type: LINK_OUT, data: { mode: 'byName', name: 'Power off' } });
      const start = globalNode({ id: 'g-start', type: ResourceFlowNodeType.INPUT_VARIABLE_CHANGED });
      wire(start, out);
      edge('g-start', 'g-out');

      await expect(scope.service.startFlow(start, { payload: {} })).rejects.toThrow(/no triggering resource/);
    });

    it('refuses a by-name send in a resource flow', async () => {
      const start = trigger();
      const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { mode: 'byName', name: 'X' } });
      wire(start, out);
      edge('start', 'out');

      await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/only works in global flows/);
    });
  });

  it('reads the variables of the flow the run is in after a hop', async () => {
    (scope.variablesService.getAll as jest.Mock).mockImplementation(async ({ flowId }: { flowId: number }) => ({
      flow: { name: `flow ${flowId}` },
      resource: {},
      global: {},
    }));
    const start = trigger();
    const out = node({ id: 'out', type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets: [send(32, 'in')] } });
    const receive = node({ id: 'in', type: LINK_IN, resourceId: 3, flowId: 32, data: { name: 'R' } });
    const write = node({
      id: 'write',
      type: SET_VARIABLES,
      resourceId: 3,
      flowId: 32,
      data: { variables: [{ key: 'copy', value: '{{variables.flow.name}}', scope: 'global' }] },
    });
    wire(start, out, receive, write);
    edge('start', 'out');
    edge('in', 'write');

    await scope.service.runFlow(3, STARTED, {});

    expect(sets()[0].slice(2, 4)).toEqual(['copy', 'flow 32']);
  });
});
