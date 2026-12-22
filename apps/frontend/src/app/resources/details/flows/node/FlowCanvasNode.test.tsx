import '@testing-library/jest-dom/vitest';
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ResourceFlowNodeType, type ResourceFlowNodeSchemaDto } from '@attraccess/react-query-client';
import type { Edge, NodeProps } from '@xyflow/react';
import { FlowCanvasNode } from './FlowCanvasNode';
import { NodeRunDataContext } from '../editSession/nodeRunDataContext';
import { createNodeRunDataStore } from '../editSession/nodeRunDataStore';

const endSession: ResourceFlowNodeSchemaDto = {
  type: ResourceFlowNodeType.OUTPUT_RESOURCE_USAGE_END_SESSION,
  inputs: ['input'],
  outputs: ['output', 'failure'],
  isInput: false,
  isOutput: true,
  supportedByResource: true,
  supportedFlowScopes: ['resource'],
  configSchema: {},
};

const flowContext = vi.hoisted(() => ({
  nodeSchemasByType: new Map<string, unknown>(),
  validationErrors: {},
  edges: [] as Edge[],
  updateNodeData: vi.fn(),
  addLiveLogReceiver: vi.fn(),
  removeLiveLogReceiver: vi.fn(),
  removeNode: vi.fn(),
  readOnly: false,
  owner: { kind: 'resource', resourceId: 1, flowId: 3 },
  resourceId: 1,
}));

vi.mock('../context/flowContext', () => ({ useFlowContext: () => flowContext }));
vi.mock('./editor', () => ({
  NodeEditor: ({ children }: { children: (openEditor: () => void) => React.ReactNode }) => children(vi.fn()),
}));
vi.mock('./preview', () => ({ useNodePreviewRows: () => [] }));
vi.mock('@xyflow/react', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@xyflow/react')>()),
  Handle: () => null,
  NodeToolbar: ({ children }: { children: React.ReactNode }) => children,
  useNodeId: () => 'end',
}));

function nodeProps(data: Record<string, unknown>): NodeProps {
  return { id: 'end', type: endSession.type, data, selected: false } as unknown as NodeProps;
}

const failureEdge: Edge = { id: 'e1', source: 'end', sourceHandle: 'failure', target: 'next', targetHandle: 'input' };
const warning = 'This connection from the failure output never runs: “On failure” does not use the failure output.';

describe('FlowCanvasNode', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    act(() => useTranslationState.getState().setLanguage('en'));
    flowContext.nodeSchemasByType = new Map([[endSession.type, endSession]]);
    flowContext.edges = [];
    flowContext.readOnly = false;
  });

  it('follows the Failure edge and the On failure setting live', () => {
    // Edge changes keep the node's data object, as in React Flow.
    const failFlow = { failureBehavior: 'fail-flow' };
    const view = render(<FlowCanvasNode {...nodeProps(failFlow)} />);
    expect(screen.queryByText(warning)).not.toBeInTheDocument();

    flowContext.edges = [failureEdge];
    view.rerender(<FlowCanvasNode {...nodeProps(failFlow)} />);
    expect(screen.getByText(warning)).toBeInTheDocument();

    flowContext.edges = [];
    view.rerender(<FlowCanvasNode {...nodeProps(failFlow)} />);
    expect(screen.queryByText(warning)).not.toBeInTheDocument();

    flowContext.edges = [failureEdge];
    view.rerender(<FlowCanvasNode {...nodeProps({ failureBehavior: 'failure-output' })} />);
    expect(screen.queryByText(warning)).not.toBeInTheDocument();

    const unset = {};
    view.rerender(<FlowCanvasNode {...nodeProps(unset)} />);
    expect(screen.getByText(warning)).toBeInTheDocument();

    flowContext.edges = [{ ...failureEdge, sourceHandle: 'output' }];
    view.rerender(<FlowCanvasNode {...nodeProps(unset)} />);
    expect(screen.queryByText(warning)).not.toBeInTheDocument();
  });

  it('sets On failure to the failure output and keeps the other data', async () => {
    flowContext.edges = [failureEdge];
    render(<FlowCanvasNode {...nodeProps({ failureBehavior: 'log-and-continue', note: 'keep me' })} />);

    await userEvent.click(screen.getByRole('button', { name: 'Use failure output' }));

    expect(flowContext.updateNodeData).toHaveBeenCalledWith('end', {
      failureBehavior: 'failure-output',
      note: 'keep me',
    });
  });

  it('speaks German formally', () => {
    act(() => useTranslationState.getState().setLanguage('de'));
    flowContext.edges = [failureEdge];
    render(<FlowCanvasNode {...nodeProps({})} />);

    expect(
      screen.getByText(
        'Diese Verbindung vom Fehlerausgang wird nie ausgeführt: „Bei Fehler“ nutzt den Fehlerausgang nicht.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Fehlerausgang nutzen' })).toBeInTheDocument();
  });

  it('marks the node with ✓ and the time of the newest test, and ✕ when it failed there', () => {
    const at = '2026-12-20T10:02:00.000Z';
    const show = (status: 'completed' | 'failed', source: 'test' | 'recorded' = 'test') =>
      render(
        <NodeRunDataContext.Provider
          value={createNodeRunDataStore({
            test: new Map(source === 'test' ? [['end', { source, status, at }]] : []),
            recorded: new Map(source === 'recorded' ? [['end', { source, status, at }]] : []),
          })}
        >
          <FlowCanvasNode {...nodeProps({})} />
        </NodeRunDataContext.Provider>,
      );

    const view = show('completed');
    expect(screen.getByText(/^✓ \d\d:\d\d$/)).toBeInTheDocument();
    expect(screen.getByText(/^Ran in the test at \d\d:\d\d$/)).toBeInTheDocument();
    view.unmount();

    const failedView = show('failed');
    expect(screen.getByText(/^✕ \d\d:\d\d$/)).toBeInTheDocument();
    failedView.unmount();

    // A recorded run of the saved flow is no test result.
    show('completed', 'recorded');
    expect(screen.queryByText(/^✓/)).toBeNull();
  });

  it('offers no delete and no change of the node while the flow is view-only', () => {
    flowContext.readOnly = true;
    flowContext.edges = [failureEdge];
    render(<FlowCanvasNode {...nodeProps({ failureBehavior: 'log-and-continue' })} />);

    expect(screen.queryByRole('button', { name: 'Use failure output' })).toBeNull();
    expect(screen.queryByRole('button', { name: /delete/i })).toBeNull();
  });
});
