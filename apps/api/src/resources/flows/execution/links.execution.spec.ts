import { FlowNodeRecord, ResourceFlowNodeType } from '@attraccess/application-models';
import { FlowExecutionError } from '../errors/flow-execution.error';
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
