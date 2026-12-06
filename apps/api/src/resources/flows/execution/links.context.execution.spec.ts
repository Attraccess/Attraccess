import { FlowNodeRecord, ResourceFlowNodeType, ResourceType } from '@attraccess/application-models';
import type { NodeExecutionContext, NodeExecutor } from '../node-executors/node-executor.interface';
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

/** What a hop hands to the receiving flow: the run's resource context and the session/meter context. */
describe('the context of a run after a link hop', () => {
  const node = (partial: Partial<FlowNodeRecord>) => scope.createNode(partial);
  const globalNode = (partial: Partial<FlowNodeRecord>) => node({ resourceId: null, flowId: 50, ...partial });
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
  const executorOf = (type: ResourceFlowNodeType) =>
    (scope.service as unknown as { nodeExecutors: Record<string, NodeExecutor> }).nodeExecutors[type];
  /** The input and context each receiver got, by node id. */
  const receivedBy = () => {
    const spy = jest.spyOn(executorOf(LINK_IN), 'execute');
    return () =>
      new Map(
        (
          spy.mock.calls as Array<
            [FlowNodeRecord, { resource?: { id: number; metadata?: unknown } }, NodeExecutionContext]
          >
        ).map(([called, input, ctx]) => [called.id, { input, ctx }]),
      );
  };

  beforeEach(() => {
    scope.flowStore.findResource.mockImplementation(async (resourceId: number) => ({
      id: resourceId,
      name: `Resource ${resourceId}`,
      type: ResourceType.Machine,
      metadata: { ip: `10.0.0.${resourceId}` },
    }));
  });

  it('gives a receiver in another resource that resource, its metadata included, and no session or meter context', async () => {
    const start = globalNode({ id: 'g-start', type: STARTED });
    const out = globalNode({
      id: 'g-out',
      type: LINK_OUT,
      data: {
        targets: [
          { flowId: 41, nodeId: 'other' },
          { flowId: 32, nodeId: 'own' },
        ],
      },
    });
    const other = node({ id: 'other', type: LINK_IN, resourceId: 4, flowId: 41, data: { name: 'B' } });
    const own = node({ id: 'own', type: LINK_IN, resourceId: 3, flowId: 32, data: { name: 'A' } });
    wire(start, out, other, own);
    edge('g-start', 'g-out');
    const received = receivedBy();

    await scope.service.runFlow(3, STARTED, { usageId: 12 }, undefined, {
      lifecycleAttemptId: 'attempt-of-3',
      actorUserId: 9,
    });

    const byId = received();
    // Resource 4's own details, not those of resource 3 that the global run started for.
    expect(byId.get('other')?.input.resource).toEqual(expect.objectContaining({ id: 4, metadata: { ip: '10.0.0.4' } }));
    expect(byId.get('other')?.ctx).toEqual(
      expect.objectContaining({ resourceId: 4, lifecycleAttemptId: undefined, metering: undefined, actorUserId: 9 }),
    );
    // A receiver of the run's own resource keeps the run's session context.
    expect(byId.get('own')?.input.resource).toEqual(expect.objectContaining({ id: 3, metadata: { ip: '10.0.0.3' } }));
    expect(byId.get('own')?.ctx).toEqual(
      expect.objectContaining({ resourceId: 3, lifecycleAttemptId: 'attempt-of-3' }),
    );
  });

  it('shares one receiver budget between the send nodes of a run, not one per send node', async () => {
    const start = node({ id: 'start', type: STARTED, resourceId: 3, flowId: 31 });
    const receivers = Array.from({ length: 64 }, (_, index) =>
      node({ id: `in-${index}`, type: LINK_IN, resourceId: 3, flowId: 32, data: { name: 'R' } }),
    );
    const targets = receivers.map((receiver) => ({ flowId: 32, nodeId: receiver.id }));
    // Five sibling send nodes with 64 receivers each: 320 receivers in one run, more than the 256 allowed.
    const sends = Array.from({ length: 5 }, (_, index) =>
      node({ id: `out-${index}`, type: LINK_OUT, resourceId: 3, flowId: 31, data: { targets } }),
    );
    wire(start, ...sends, ...receivers);
    for (const send of sends) edge('start', send.id);

    await expect(scope.service.runFlow(3, STARTED, {})).rejects.toThrow(/at most 256 receivers/);
  });
});
