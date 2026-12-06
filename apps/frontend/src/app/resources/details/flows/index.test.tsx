import { useState, type Dispatch, type SetStateAction, type ReactNode } from 'react';
import { cleanup, render, act, fireEvent, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, useLocation } from 'react-router-dom';
import type { Node, Edge } from '@xyflow/react';
import { afterEach, beforeEach, vi, expect, it } from 'vitest';
import { FlowEditor } from './FlowEditor';
const state = vi.hoisted(() => ({
  original: undefined as
    | undefined
    | {
        nodes: Node[];
        edges: Edge[];
        validationErrors?: { nodeId: string; field: string; code?: string; message: string }[];
      },
  fetching: false,
  failed: false,
  schemas: [] as undefined | { type: string }[],
  schemasFailed: false,
  save: vi.fn(),
  error: vi.fn(),
  invalidate: vi.fn(),
  refresh: vi.fn(),
  fit: vi.fn(),
  internalNode: vi.fn(),
  add: vi.fn(),
  copy: vi.fn(),
  cut: vi.fn(),
  paste: vi.fn(),
  receive: vi.fn(),
  remove: vi.fn(),
  validation: vi.fn(),
  imported: vi.fn(),
  exported: vi.fn(),
  confetti: vi.fn(),
  createConfetti: vi.fn(),
  clearConfetti: vi.fn(),
  destroyConfetti: vi.fn(),
  nodes: [] as Node[],
  edges: [] as Edge[],
  setNodes: undefined as unknown as Dispatch<SetStateAction<Node[]>>,
  setEdges: undefined as unknown as Dispatch<SetStateAction<Edge[]>>,
  options: {} as { onSuccess: () => void; onError: (e: unknown) => void },
  flowProps: {} as {
    nodes: Node[];
    edges: Edge[];
    panOnDrag: unknown;
    selectionOnDrag: boolean;
    onDrop: (e: unknown) => void;
  },
  live: undefined as undefined | ((log: { type: string }) => void),
  permissions: ['resources.update'] as string[],
  mqttServers: [{ id: 1, name: 'Broker' }] as { id: number; name: string }[],
  explorer: vi.fn(),
}));
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  ...(await (() => ({
    useTranslations: () => ({ t: (key: string) => key, tExists: () => true }),
  }))()),
}));
vi.mock('../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));
vi.mock('./mqttExplorer', () => ({
  FlowMqttExplorer: (props: { isOpen: boolean; onClose: () => void; mqttNodes: unknown[] }) => {
    state.explorer(props);
    return props.isOpen ? (
      <aside data-testid="mqtt-explorer">
        <button onClick={props.onClose}>Close explorer</button>
      </aside>
    ) : null;
  },
}));
vi.mock('@attraccess/ui', () => ({ useAppTheme: () => ({ resolvedTheme: 'light' }) }));
vi.mock('../../../../stores/ptr.store', () => ({ usePtrStore: () => ({ setPullToRefreshIsEnabled: state.refresh }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => ({ apiError: state.error }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetResourceFlow: () => ({ data: { id: 3, name: 'Main flow' } }),
  useGetResourceFlowCanvas: () => ({
    data: state.original,
    isFetching: state.fetching,
    isError: state.failed,
  }),
  UseGetResourceFlowCanvasKeyFn: ({ path }: { path: { resourceId: number; flowId: number } }) => [
    'flow',
    path.resourceId,
    path.flowId,
  ],
  useListResourceFlowsKey: 'flows',
  useSaveResourceFlowCanvas: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.save };
  },
  useGetNodeSchemas: () => ({ data: state.schemas, isError: state.schemasFailed }),
  useMqttServersGetAll: (_clientOptions: unknown, _key: unknown, options?: { enabled?: boolean }) => ({
    data: options?.enabled === false ? undefined : state.mqttServers,
  }),
  useGetGlobalFlowCanvas: () => ({ data: undefined, isFetching: false, isError: false }),
  useGetGlobalFlowNodeSchemas: () => ({ data: undefined }),
  useSaveGlobalFlowCanvas: () => ({ mutate: vi.fn() }),
}));
vi.mock('js-confetti', () => ({
  default: class {
    constructor() {
      state.createConfetti();
    }
    addConfetti = state.confetti;
    clearCanvas = state.clearConfetti;
    destroyCanvas = state.destroyConfetti;
  },
}));
vi.mock('@xyflow/react', () => ({
  BackgroundVariant: { Dots: 'dots' },
  SelectionMode: { Partial: 'partial' },
  useReactFlow: () => ({
    fitView: state.fit,
    getInternalNode: state.internalNode,
    screenToFlowPosition: ({ x, y }: { x: number; y: number }) => ({ x: x - 10, y: y - 20 }),
  }),
  ReactFlow: ({ children, ...props }: typeof state.flowProps & { children: ReactNode }) => {
    state.flowProps = props;
    return <div data-testid="canvas">{children}</div>;
  },
  Panel: ({ children }: { children: ReactNode }) => children,
  Controls: () => null,
  Background: () => null,
}));
vi.mock('./context/index', async () => {
  // One shared flow state for every consumer, like the real provider.
  const { createContext, useContext } = await import('react');
  const FlowStateContext = createContext<object | null>(null);
  return {
    FlowProvider: ({ children }: { children: ReactNode }) => {
      const [nodes, setNodes] = useState<Node[]>([]);
      const [edges, setEdges] = useState<Edge[]>([]);
      Object.assign(state, { nodes, edges, setNodes, setEdges });
      const value = {
        nodes,
        edges,
        setNodes,
        setEdges,
        addNode: state.add,
        copySelectedNodes: state.copy,
        cutSelectedNodes: state.cut,
        pasteNodes: state.paste,
        addLiveLogReceiver: state.receive,
        removeLiveLogReceiver: state.remove,
        setValidationErrors: state.validation,
        flowNodeTypes: {},
        owner: { kind: 'resource', resourceId: 7, flowId: 3 },
      };
      return <FlowStateContext.Provider value={value}>{children}</FlowStateContext.Provider>;
    },
    useFlowContext: () => useContext(FlowStateContext),
  };
});
vi.mock('./flowImportExport', () => ({
  useFlowImportExport: () => ({ handleImportClick: state.imported, handleExport: state.exported }),
}));
vi.mock('./nodeCatalog', () => ({
  NodeCatalogPanel: ({ onSelect }: { onSelect: (type: string) => void }) => (
    <button onClick={() => onSelect('trigger')}>Insert trigger</button>
  ),
}));
vi.mock('./edgeWithDeleteButton', () => ({ EdgeWithDeleteButton: () => null }));
vi.mock('./FlowNodeQuerySelection', () => ({ FlowNodeQuerySelection: () => null }));
vi.mock('./logViewer', () => ({
  LogViewer: ({
    children,
    confettiEnabled,
    onConfettiEnabledChange,
  }: {
    children: (open: () => void) => ReactNode;
    confettiEnabled: boolean;
    onConfettiEnabledChange: (enabled: boolean) => void;
  }) => (
    <>
      {children(vi.fn())}
      <input
        type="checkbox"
        aria-label="Confetti"
        checked={confettiEnabled}
        onChange={(event) => onConfettiEnabledChange(event.target.checked)}
      />
    </>
  ),
}));
vi.mock('./variablesModal', () => ({
  VariablesModal: ({ children }: { children: (open: () => void) => ReactNode }) => children(vi.fn()),
}));
// A page, so that a navigation re-renders the editor (the mocks read `state` on render).
function EditorPage() {
  useLocation();
  return <FlowEditor owner={{ kind: 'resource', resourceId: 7, flowId: 3 }} />;
}
function show() {
  const router = createMemoryRouter(
    [
      { path: '/resources/:id/flows/:flowId', element: <EditorPage /> },
      { path: '/elsewhere', element: <p>Elsewhere</p> },
    ],
    { initialEntries: ['/resources/7/flows/3'] },
  );
  return Object.assign(render(<RouterProvider router={router} />), { router });
}
function saveButton() {
  return document.querySelector('svg.lucide-save')?.closest('button') as HTMLButtonElement;
}
beforeEach(() => {
  vi.clearAllMocks();
  state.internalNode.mockReset();
  state.original = {
    nodes: [
      { id: 'one', type: 'trigger', position: { x: 0, y: 0 }, data: {} },
      { id: 'two', type: 'action', position: { x: 100, y: 200 }, data: {} },
    ],
    edges: [{ id: 'edge', source: 'one', target: 'two' }],
  };
  state.fetching = false;
  state.failed = false;
  state.schemas = [{ type: 'trigger' }, { type: 'action' }];
  state.schemasFailed = false;
  state.permissions = ['resources.update'];
  state.mqttServers = [{ id: 1, name: 'Broker' }];
  window.localStorage.clear();
  state.receive.mockImplementation((listener: typeof state.live) => {
    state.live = listener;
  });
});
afterEach(cleanup);

it('loads saved nodes and validation, disables saving unchanged graphs and restores pull-to-refresh on unmount', () => {
  state.original!.validationErrors = [{ nodeId: 'one', field: 'data', code: 'invalid', message: 'Missing config' }];
  const view = show();
  expect(state.nodes).toEqual(state.original?.nodes);
  expect(state.validation).toHaveBeenCalledWith([
    { nodeId: 'one', field: 'data', code: 'invalid', message: 'Missing config' },
  ]);
  expect(saveButton()).toBeDisabled();
  expect(state.refresh).toHaveBeenCalledWith(false);
  view.unmount();
  expect(state.refresh).toHaveBeenLastCalledWith(true);
  expect(state.remove).toHaveBeenCalledWith(state.live);
});

it.each(['type', 'position', 'data', 'identity', 'count'] as const)(
  'detects changed node %s and saves the graph',
  (change) => {
    show();
    act(() =>
      state.setNodes((previous) =>
        change === 'count'
          ? previous.slice(1)
          : previous.map((node, index) =>
              index
                ? node
                : {
                    ...node,
                    ...(change === 'type'
                      ? { type: 'other' }
                      : change === 'position'
                        ? { position: { x: 30, y: 10 } }
                        : change === 'data'
                          ? { data: { value: true } }
                          : { id: 'new' }),
                  },
            ),
      ),
    );
    expect(saveButton()).toBeEnabled();
    fireEvent.click(saveButton());
    // Without node "one" its edge leads nowhere, so the save leaves it out.
    const edges = change === 'count' || change === 'identity' ? [] : state.edges;
    expect(state.save).toHaveBeenCalledWith({
      path: { resourceId: 7, flowId: 3 },
      body: { nodes: state.nodes, edges },
    });
    act(() => state.options.onSuccess());
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['flow', 7, 3] });
  },
);

it.each(['source', 'target', 'identity', 'count'] as const)('detects changed edge %s', (change) => {
  show();
  act(() =>
    state.setEdges((previous) =>
      change === 'count'
        ? []
        : previous.map((edge) => ({
            ...edge,
            ...(change === 'source' ? { source: 'two' } : change === 'target' ? { target: 'one' } : { id: 'other' }),
          })),
    ),
  );
  expect(saveButton()).toBeEnabled();
});

it('supports keyboard copy/cut/paste/select-all without hijacking text inputs', () => {
  show();
  fireEvent.keyDown(document.body, { key: 'c', ctrlKey: true });
  fireEvent.keyDown(document.body, { key: 'x', metaKey: true });
  fireEvent.mouseMove(screen.getByTestId('canvas'), { clientX: 200, clientY: 300 });
  fireEvent.keyDown(document.body, { key: 'v', ctrlKey: true });
  expect(state.copy).toHaveBeenCalledOnce();
  expect(state.cut).toHaveBeenCalledOnce();
  expect(state.paste).toHaveBeenCalledWith({ x: 190, y: 280 });
  fireEvent.keyDown(document.body, { key: 'a', ctrlKey: true });
  expect(state.nodes.every((node) => node.selected)).toBe(true);
  const input = document.createElement('input');
  document.body.append(input);
  fireEvent.keyDown(input, { key: 'c', ctrlKey: true });
  expect(state.copy).toHaveBeenCalledOnce();
  input.remove();
});

it('adds catalog and dropped nodes, switches canvas mode and lays out the graph', () => {
  show();
  fireEvent.click(screen.getByText('Insert trigger'));
  expect(state.add).toHaveBeenCalledWith(expect.objectContaining({ type: 'trigger', position: { x: 400, y: 0 } }));
  act(() =>
    state.flowProps.onDrop({
      preventDefault: vi.fn(),
      dataTransfer: { getData: () => 'action' },
      clientX: 50,
      clientY: 100,
    }),
  );
  expect(state.add).toHaveBeenLastCalledWith(
    expect.objectContaining({ type: 'action', position: { x: 40, y: 80 }, data: { __centerOnDrop: true } }),
  );
  fireEvent.click(screen.getByRole('button', { name: 'actions.modePan' }));
  expect(state.flowProps.panOnDrag).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'actions.modeSelect' }));
  expect(state.flowProps.selectionOnDrag).toBe(true);
  fireEvent.click(document.querySelector('svg.lucide-layout-grid')?.closest('button') as HTMLButtonElement);
  expect(state.fit).toHaveBeenCalled();
  expect(state.nodes.every((node) => Number.isFinite(node.position.x))).toBe(true);
});

it('auto-aligns using measured handles and preserves positions, data and connections through save and reload', () => {
  state.original = {
    nodes: ['if', 'left', 'right'].map((id) => ({
      id,
      data: { label: id, custom: { retained: true } },
      position: { x: 0, y: 0 },
      measured: { width: 256, height: 100 },
    })),
    edges: [
      { id: 'left-edge', source: 'if', target: 'left', sourceHandle: 'yes', targetHandle: 'input' },
      { id: 'right-edge', source: 'if', target: 'right', sourceHandle: 'no', targetHandle: 'input' },
    ],
  };
  state.internalNode.mockImplementation((id: string) =>
    id === 'if'
      ? {
          internals: {
            handleBounds: {
              source: [
                { id: 'no', x: 256 },
                { id: 'yes', x: 0 },
              ],
            },
          },
        }
      : undefined,
  );
  const original = state.original;
  const view = show();
  fireEvent.click(document.querySelector('svg.lucide-layout-grid')?.closest('button') as HTMLButtonElement);
  const byId = Object.fromEntries(state.nodes.map((node) => [node.id, node]));
  expect(byId.left.position.x).toBeLessThan(byId.right.position.x);
  expect(state.edges).toEqual(state.original.edges);

  // Model a server round trip with serialized data and a fresh page mount.
  state.save.mockImplementationOnce(({ body }: { body: { nodes: Node[]; edges: Edge[] } }) => {
    state.original = JSON.parse(JSON.stringify(body));
  });
  const aligned = structuredClone({ nodes: state.nodes, edges: state.edges });
  fireEvent.click(saveButton());
  expect(state.save).toHaveBeenCalledWith({ path: { resourceId: 7, flowId: 3 }, body: aligned });
  view.unmount();
  show();
  expect(state.nodes).toEqual(aligned.nodes);
  expect(state.nodes.map((node) => node.data)).toEqual(original.nodes.map((node) => node.data));
  expect(state.edges).toEqual(original.edges);
  expect(saveButton()).toBeDisabled();
});

it('keeps confetti off until enabled, distinguishes failures and clears animations when disabled', () => {
  const view = show();
  expect(screen.getByRole('checkbox', { name: 'Confetti' })).not.toBeChecked();
  expect(state.createConfetti).not.toHaveBeenCalled();
  act(() => state.live?.({ type: 'flow.start' }));
  expect(state.flowProps.edges[0].animated).toBe(true);
  act(() => state.live?.({ type: 'flow.completed' }));
  expect(state.flowProps.edges[0].animated).toBe(false);
  expect(state.confetti).not.toHaveBeenCalled();
  act(() => {
    state.live?.({ type: 'node.processing.failed' });
    state.live?.({ type: 'flow.completed' });
  });
  expect(state.confetti).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Confetti' }));
  expect(state.createConfetti).toHaveBeenCalledOnce();
  act(() => state.live?.({ type: 'flow.completed' }));
  expect(state.confetti).toHaveBeenCalledWith();
  act(() => {
    state.live?.({ type: 'flow.start' });
    state.live?.({ type: 'node.processing.failed' });
  });
  act(() => state.live?.({ type: 'flow.completed' }));
  expect(state.confetti).toHaveBeenLastCalledWith(expect.objectContaining({ confettiNumber: 2 }));

  fireEvent.click(screen.getByRole('checkbox', { name: 'Confetti' }));
  expect(state.clearConfetti).toHaveBeenCalledOnce();
  expect(state.destroyConfetti).toHaveBeenCalledOnce();
  state.confetti.mockClear();
  act(() => state.live?.({ type: 'flow.completed' }));
  expect(state.confetti).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Confetti' }));
  view.unmount();
  expect(state.clearConfetti).toHaveBeenCalledTimes(2);
  expect(state.destroyConfetti).toHaveBeenCalledTimes(2);
  show();
  expect(screen.getByRole('checkbox', { name: 'Confetti' })).not.toBeChecked();
});

it('shows loading and errors and routes import/export actions', () => {
  state.original = undefined;
  state.fetching = true;
  const view = show();
  expect(screen.getByRole('status', { name: 'loading' })).toBeTruthy();
  expect(screen.getByRole('button', { name: 'actions.import' })).toBeDisabled();
  view.unmount();
  state.fetching = false;
  state.failed = true;
  show();
  expect(screen.getByRole('alert', { name: 'loadError' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'actions.import' }));
  fireEvent.click(screen.getByRole('button', { name: 'actions.export' }));
  expect(state.imported).toHaveBeenCalledOnce();
  expect(state.exported).toHaveBeenCalledOnce();
  const error = new Error('Denied');
  act(() => state.options.onError(error));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ error }));
});

it('mounts the canvas only once the node schemas are in, whichever loads first', async () => {
  // Flow first: the saved nodes wait behind the loading overlay until the schemas arrive.
  state.schemas = undefined;
  const view = show();
  expect(screen.getByRole('status', { name: 'loading' })).toBeTruthy();
  expect(screen.queryByTestId('canvas')).toBeNull();
  expect(state.nodes).toEqual(state.original?.nodes);

  state.schemas = [{ type: 'trigger' }, { type: 'action' }];
  // Re-render the page (the schema mock reads `state` on render); a same-path navigation does that under the data router.
  await act(() => view.router.navigate('/resources/7/flows/3', { replace: true }));
  expect(screen.getByTestId('canvas')).toBeTruthy();
  expect(state.flowProps.nodes).toEqual(state.original?.nodes);
  expect(screen.queryByRole('status')).toBeNull();
  view.unmount();

  // Schemas first: the canvas is there while the flow itself still loads.
  state.original = undefined;
  state.fetching = true;
  show();
  expect(screen.getByTestId('canvas')).toBeTruthy();
  expect(screen.getByRole('status', { name: 'loading' })).toBeTruthy();
});

it('still shows the canvas when the node schemas fail to load', async () => {
  state.schemas = undefined;
  state.schemasFailed = true;
  const view = show();
  expect(screen.getByTestId('canvas')).toBeTruthy();
  expect(screen.queryByRole('status')).toBeNull();

  // A refetch (window focus, reconnect, a new reader) sets a failed query without data back to pending. The canvas
  // stays mounted, so its viewport, open panels and node state survive.
  state.schemasFailed = false;
  // Re-render the page (the schema mock reads `state` on render); a same-path navigation does that under the data router.
  await act(() => view.router.navigate('/resources/7/flows/3', { replace: true }));
  expect(screen.getByTestId('canvas')).toBeTruthy();
  expect(screen.queryByRole('status')).toBeNull();
});

const explorerButton = () => screen.queryByRole('button', { name: 'actions.mqttExplorer' });

it('toggles the MQTT explorer from the toolbar, beside the unchanged flow', () => {
  show();
  expect(explorerButton()).toHaveAttribute('aria-pressed', 'false');
  expect(screen.queryByTestId('mqtt-explorer')).toBeNull();

  fireEvent.click(explorerButton() as HTMLElement);
  expect(screen.getByTestId('mqtt-explorer')).toBeTruthy();
  expect(explorerButton()).toHaveAttribute('aria-pressed', 'true');
  // Opening the explorer does not touch the flow.
  expect(saveButton()).toBeDisabled();
  expect(state.save).not.toHaveBeenCalled();

  fireEvent.click(screen.getByText('Close explorer'));
  expect(screen.queryByTestId('mqtt-explorer')).toBeNull();
  expect(explorerButton()).toHaveAttribute('aria-pressed', 'false');
});

it("hands the explorer only the MQTT nodes' server and topic, stable across canvas changes", () => {
  state.original?.nodes.push({
    id: 'mqtt',
    type: 'output.mqtt.sendMessage',
    position: { x: 0, y: 400 },
    data: { serverId: 1, topic: 'lamp/set' },
  });
  show();
  fireEvent.click(explorerButton() as HTMLElement);
  const first = state.explorer.mock.lastCall?.[0] as { mqttNodes: unknown[]; onClose: () => void };
  expect(first.mqttNodes).toEqual([{ serverId: 1, topic: 'lamp/set' }]);

  // Dragging a node hands out new nodes, but the explorer's props keep their identity.
  act(() =>
    state.setNodes((previous) => previous.map((node) => ({ ...node, position: { x: node.position.x + 5, y: 0 } }))),
  );
  const moved = state.explorer.mock.lastCall?.[0] as typeof first;
  expect(moved.mqttNodes).toBe(first.mqttNodes);
  expect(moved.onClose).toBe(first.onClose);

  act(() =>
    state.setNodes((previous) =>
      previous.map((node) => (node.id === 'mqtt' ? { ...node, data: { serverId: 1, topic: 'lamp/state' } } : node)),
    ),
  );
  const retopiced = state.explorer.mock.lastCall?.[0] as typeof first;
  expect(retopiced.mqttNodes).toEqual([{ serverId: 1, topic: 'lamp/state' }]);
});

it('looks like its toolbar neighbours while closed and stands out while open', () => {
  show();
  const importButton = screen.getByRole('button', { name: 'actions.import' });
  expect(explorerButton()?.className).toBe(importButton.className);
  fireEvent.click(explorerButton() as HTMLElement);
  expect(explorerButton()?.className).not.toBe(importButton.className);
});

it('still toggles the explorer when browser storage is unavailable', () => {
  const getItem = vi.spyOn(window.localStorage, 'getItem').mockImplementation(() => {
    throw new Error('SecurityError');
  });
  const setItem = vi.spyOn(window.localStorage, 'setItem').mockImplementation(() => {
    throw new Error('QuotaExceededError');
  });
  try {
    show();
    expect(screen.queryByTestId('mqtt-explorer')).toBeNull();
    fireEvent.click(explorerButton() as HTMLElement);
    expect(screen.getByTestId('mqtt-explorer')).toBeTruthy();
    fireEvent.click(explorerButton() as HTMLElement);
    expect(screen.queryByTestId('mqtt-explorer')).toBeNull();
    expect(setItem).toHaveBeenCalled();
  } finally {
    getItem.mockRestore();
    setItem.mockRestore();
  }
});

it('remembers the explorer panel per browser', () => {
  const first = show();
  fireEvent.click(explorerButton() as HTMLElement);
  first.unmount();
  show();
  expect(screen.getByTestId('mqtt-explorer')).toBeTruthy();
});

it('hides the MQTT explorer without the permission to edit resources', () => {
  state.permissions = [];
  show();
  expect(explorerButton()).toBeNull();
  expect(screen.queryByTestId('mqtt-explorer')).toBeNull();
});

it('hides the MQTT explorer while no MQTT server exists', () => {
  state.mqttServers = [];
  show();
  expect(explorerButton()).toBeNull();
});

it('asks before leaving a changed flow for another page, and not once the refetched flow matches', async () => {
  const view = show();
  act(() => state.setNodes((previous) => previous.slice(1)));
  await act(() => view.router.navigate('/elsewhere'));
  expect(await screen.findByText('unsavedChanges.title')).toBeTruthy();
  expect(view.router.state.location.pathname).toBe('/resources/7/flows/3');

  fireEvent.click(screen.getByText('unsavedChanges.stay'));
  await waitFor(() => expect(screen.queryByText('unsavedChanges.title')).toBeNull());
  expect(view.router.state.location.pathname).toBe('/resources/7/flows/3');
  expect(state.nodes).toHaveLength(1);

  // As after a save: the refetched flow matches the editor again, so leaving no longer asks.
  state.original = { nodes: state.nodes, edges: state.edges };
  fireEvent.click(screen.getByRole('button', { name: 'actions.modePan' }));
  expect(saveButton()).toBeDisabled();
  await act(() => view.router.navigate('/elsewhere'));
  expect(screen.getByText('Elsewhere')).toBeTruthy();
});
