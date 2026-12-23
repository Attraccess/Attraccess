import '@testing-library/jest-dom/vitest';
import { useEffect } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { EdgeChangeset, NodeChangeset, ReactFlow, type NodeProps } from '@xyflow/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FlowProvider, useFlowContext, type FlowContextType } from './index';
import { FlowEditSessionContext, type FlowEditSessionContextType } from '../editSession/flowEditSessionContext';

const state = vi.hoisted(() => ({
  schemas: undefined as
    undefined | { type: string; label: string; outputs: string[]; configSchema?: Record<string, unknown> }[],
  mounts: vi.fn(),
  rendered: vi.fn(),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ResourceFlowNodeType: (await importOriginal<typeof import('@attraccess/react-query-client')>()).ResourceFlowNodeType,
  useGetOneResourceById: () => ({ data: undefined }),
  useGetNodeSchemas: () => ({ data: state.schemas, isLoading: false, isError: false }),
  useGetGlobalFlowNodeSchemas: () => ({ data: undefined, isLoading: false, isError: false }),
}));
vi.mock('../liveLogs', () => ({ useLiveLogs: () => ({ liveLogs: [] }) }));
vi.mock('../useFlowLogKeepAlive', () => ({ useFlowLogKeepAlive: () => ({ isPausedForInactivity: false }) }));
vi.mock('../node/index', () => ({
  AttraccessNode: (props: {
    schema: { type: string };
    validationErrors?: { message: string }[];
    node: NodeProps;
    onUseFailureOutput?: () => void;
  }) => {
    state.rendered(props);
    useEffect(() => {
      state.mounts(props.node.id);
    }, []); // eslint-disable-line react-hooks/exhaustive-deps -- counts mounts only
    return (
      <div data-testid={`node-${props.node.id}`}>
        {props.schema.type}: {props.validationErrors?.map((error) => error.message).join(' ') ?? 'ok'}
        {props.onUseFailureOutput && <button onClick={props.onUseFailureOutput}>use failure output</button>}
      </div>
    );
  },
}));

let context: FlowContextType;

function Canvas() {
  context = useFlowContext();
  const NodeComponent = context.flowNodeTypes['trigger'];
  if (!NodeComponent) return null;
  const nodeProps = { id: 'one', type: 'trigger', data: {} } as unknown as NodeProps;
  return <NodeComponent {...nodeProps} />;
}

function show() {
  return render(
    <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
      <Canvas />
    </FlowProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  state.schemas = [
    { type: 'trigger', label: 'Trigger', outputs: [] },
    { type: 'action', label: 'Action', outputs: [] },
  ];
});
afterEach(cleanup);

it('keeps every node type component identical across validation errors, node changes and re-renders', () => {
  const view = show();
  const first = context.flowNodeTypes;
  expect(Object.keys(first).sort()).toEqual(['action', 'trigger']);
  expect(first['trigger']).toBe(first['action']);

  act(() => context.setValidationErrors([{ nodeId: 'one', field: 'data', message: 'Missing config' }]));
  act(() => context.setNodes([{ id: 'one', type: 'trigger', position: { x: 0, y: 0 }, data: {} }]));
  act(() => context.setEdges([{ id: 'edge', source: 'one', target: 'one' }]));
  view.rerender(
    <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
      <Canvas />
    </FlowProvider>,
  );

  expect(context.flowNodeTypes['trigger']).toBe(first['trigger']);
  expect(context.flowNodeTypes['action']).toBe(first['action']);

  // A refetch that returns the same node types in a new array (other order, other labels) keeps the object itself.
  const sameTypes = context.flowNodeTypes;
  state.schemas = [
    { type: 'action', label: 'Action (new)', outputs: [] },
    { type: 'trigger', label: 'Trigger (new)', outputs: [] },
  ];
  view.rerender(
    <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
      <Canvas />
    </FlowProvider>,
  );
  expect(context.flowNodeTypes).toBe(sameTypes);
});

function RealCanvas({ onError }: { onError: (code: string, message: string) => void }) {
  context = useFlowContext();
  return <ReactFlow nodes={context.nodes} edges={context.edges} nodeTypes={context.flowNodeTypes} onError={onError} />;
}

it('gives React Flow no reason to warn about new node types (#002) or unknown ones (#003)', () => {
  // React Flow checks node types only in development builds.
  vi.stubEnv('NODE_ENV', 'development');
  const onError = vi.fn();
  const flow = () => (
    <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
      <RealCanvas onError={onError} />
    </FlowProvider>
  );
  try {
    const view = render(flow());
    act(() => context.setNodes([{ id: 'one', type: 'trigger', position: { x: 0, y: 0 }, data: {} }]));
    act(() => context.setValidationErrors([{ nodeId: 'one', field: 'data', message: 'Missing config' }]));
    act(() => context.setEdges([{ id: 'edge', source: 'one', target: 'one' }]));
    state.schemas = [...(state.schemas ?? [])];
    view.rerender(flow());

    expect(screen.getByTestId('node-one')).toHaveTextContent(/^trigger: Missing config$/);
    // happy-dom has no layout or stylesheet, so React Flow also reports #004 and #013; only the node type codes count.
    const nodeTypeErrors = onError.mock.calls.filter(([code]) => code === '002' || code === '003');
    expect(nodeTypeErrors).toEqual([]);
  } finally {
    vi.unstubAllEnvs();
  }
});

it('shows validation errors on the right node without remounting it', () => {
  show();
  expect(screen.getByTestId('node-one')).toHaveTextContent('trigger: ok');

  act(() =>
    context.setValidationErrors([
      { nodeId: 'one', field: 'data', message: 'Missing config.' },
      { nodeId: 'one', field: 'server', message: 'No server.' },
      { nodeId: 'two', field: 'data', message: 'Other node.' },
    ]),
  );
  expect(screen.getByTestId('node-one')).toHaveTextContent(/^trigger: Missing config\. No server\.$/);

  act(() => context.setValidationErrors([]));
  expect(screen.getByTestId('node-one')).toHaveTextContent('trigger: ok');
  expect(state.mounts).toHaveBeenCalledTimes(1);
});

it('has no node types until the schemas arrive', () => {
  state.schemas = undefined;
  show();
  expect(context.flowNodeTypes).toEqual({});
  expect(screen.queryByTestId('node-one')).toBeNull();
});

it('removes the edges of a node it removes and keeps the others', () => {
  show();
  const position = { x: 0, y: 0 };
  act(() =>
    context.setNodes([
      { id: 'nut', type: 'trigger', position, data: {} },
      { id: 'FAIL', type: 'action', position, data: {} },
      { id: 'OK', type: 'action', position, data: {} },
    ]),
  );
  act(() =>
    context.setEdges([
      { id: 'failure', source: 'nut', sourceHandle: 'failure', target: 'FAIL' },
      { id: 'success', source: 'nut', sourceHandle: 'success', target: 'OK' },
      { id: 'onwards', source: 'FAIL', target: 'OK' },
    ]),
  );

  act(() => context.removeNode('FAIL'));

  expect(context.nodes.map((node) => node.id)).toEqual(['nut', 'OK']);
  expect(context.edges.map((edge) => edge.id)).toEqual(['success']);
});

it('warns about a Failure edge that never runs and switches On failure without dropping other data', () => {
  state.schemas = [
    { type: 'trigger', label: 'Trigger', outputs: [] },
    {
      type: 'plugin.fake.command',
      label: 'Command',
      outputs: ['output', 'failure'],
      configSchema: { properties: { failureBehavior: { type: 'string' } } },
    },
  ];
  // React Flow keeps unmeasured nodes hidden in happy-dom, so the button is found by text, not by role.
  render(
    <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
      <RealCanvas onError={vi.fn()} />
    </FlowProvider>,
  );
  const position = { x: 0, y: 0 };
  act(() =>
    context.setNodes([
      { id: 'cmd', type: 'plugin.fake.command', position, data: { command: 'on', failureBehavior: 'fail-flow' } },
      { id: 'next', type: 'trigger', position, data: {} },
    ]),
  );
  expect(screen.queryByText('use failure output')).toBeNull();

  act(() => context.setEdges([{ id: 'fail', source: 'cmd', sourceHandle: 'failure', target: 'next' }]));
  act(() => screen.getByText('use failure output').click());

  expect(context.nodes.find((node) => node.id === 'cmd')?.data).toEqual({
    command: 'on',
    failureBehavior: 'failure-output',
  });
  expect(screen.queryByText('use failure output')).toBeNull();

  act(() => context.updateNodeData('cmd', { command: 'on', failureBehavior: 'log-and-continue' }));
  expect(screen.getByText('use failure output')).toBeInTheDocument();
  act(() => context.setEdges([]));
  expect(screen.queryByText('use failure output')).toBeNull();
});

describe('in an edit session', () => {
  const startTest = vi.fn();
  const showIn = (readOnly: boolean) =>
    render(
      <FlowEditSessionContext.Provider
        value={{ readOnly, startTest, lastTest: null } as unknown as FlowEditSessionContextType}
      >
        <FlowProvider owner={{ kind: 'resource', resourceId: 7, flowId: 3 }}>
          <Canvas />
        </FlowProvider>
      </FlowEditSessionContext.Provider>,
    );
  const position = { x: 0, y: 0 };

  it('lets a view-only canvas select nodes, but not move, add, remove or connect them', () => {
    showIn(true);
    expect(context.readOnly).toBe(true);
    act(() => context.setNodes([{ id: 'one', type: 'trigger', position, data: {} }]));

    act(() => context.onNodesChange(new NodeChangeset([{ type: 'position', id: 'one', position: { x: 50, y: 50 } }])));
    act(() => context.onNodesChange(new NodeChangeset([{ type: 'remove', id: 'one' }])));
    act(() => context.addNode({ id: 'two', type: 'action', position, data: {} }));
    act(() => context.removeNode('one'));
    act(() => context.onConnect({ source: 'one', target: 'one', sourceHandle: null, targetHandle: null }));
    expect(context.nodes).toEqual([{ id: 'one', type: 'trigger', position, data: {} }]);
    expect(context.edges).toEqual([]);

    act(() => context.onNodesChange(new NodeChangeset([{ type: 'select', id: 'one', selected: true }])));
    expect(context.nodes[0].selected).toBe(true);
  });

  it('lets a view-only canvas select edges, but remove them only while editing', () => {
    const edge = { id: 'edge', source: 'one', target: 'two' };
    const select = () => context.onEdgesChange(new EdgeChangeset([{ type: 'select', id: 'edge', selected: true }]));
    const remove = () => context.onEdgesChange(new EdgeChangeset([{ type: 'remove', id: 'edge' }]));

    showIn(true);
    act(() => context.setEdges([edge]));
    act(select);
    act(remove);
    expect(context.edges).toEqual([{ ...edge, selected: true }]);
    cleanup();

    showIn(false);
    act(() => context.setEdges([edge]));
    act(select);
    expect(context.edges).toEqual([{ ...edge, selected: true }]);
    act(remove);
    expect(context.edges).toEqual([]);
  });

  it('tests the unsaved canvas, the whole flow or up to one node', async () => {
    showIn(false);
    expect(context.readOnly).toBe(false);
    act(() =>
      context.setNodes([
        { id: 'one', type: 'trigger', position, data: {} },
        { id: 'two', type: 'action', position, data: { on: true } },
      ]),
    );
    act(() =>
      context.setEdges([
        { id: 'edge', source: 'one', target: 'two' },
        { id: 'dangling', source: 'one', target: 'gone' },
      ]),
    );

    await act(() => context.testFlow());
    const draft = {
      nodes: context.nodes,
      edges: [{ id: 'edge', source: 'one', target: 'two' }],
    };
    expect(startTest).toHaveBeenLastCalledWith(draft, undefined);

    await act(() => context.loadInputFor('two'));
    expect(startTest).toHaveBeenLastCalledWith(draft, 'two');
  });
});
