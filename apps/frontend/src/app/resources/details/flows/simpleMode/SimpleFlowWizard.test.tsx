import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { toGraph } from '@attraccess/application-models';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { EditorState } from '../editorBridge';
import { SimpleFlowWizard } from './SimpleFlowWizard';
import { FlowEditSessionContext, type FlowEditSessionContextType } from '../editSession/flowEditSessionContext';

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const state = vi.hoisted(() => ({ canvas: undefined as unknown, save: vi.fn(), isFetching: false }));

vi.mock('../flowOwner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../flowOwner')>()),
  useFlowCanvasQuery: () => ({ data: state.canvas, isFetching: state.isFetching, isError: false }),
  useSaveFlowCanvas: () => ({ saveAsync: state.save, isPending: false }),
  useFlowNodeSchemasQuery: () => ({ data: [] }),
}));
vi.mock('../FlowUnsavedChangesGuard', () => ({ FlowUnsavedChangesGuard: () => null }));
vi.mock('./SimpleFlowSharedMachineWarning', () => ({ SimpleFlowSharedMachineWarning: () => null }));
// Like the real card, this one reports its validity after every render: the wizard must not re-render forever for it.
vi.mock('./SimpleFlowDeviceCard', async () => {
  const { useEffect } = await import('react');
  return {
    SimpleFlowDeviceCard: ({
      device,
      isDuplicate,
      isDisabled,
      onChange,
      onValidityChange,
    }: {
      device: { deviceId: string };
      isDuplicate: boolean;
      isDisabled: boolean;
      onChange: (device: unknown) => void;
      onValidityChange: (isValid: boolean) => void;
    }) => {
      useEffect(() => onValidityChange(true));
      return (
        <div>
          <p>
            device {device.deviceId || 'empty'}
            {isDisabled && ' (view only)'}
          </p>
          {isDuplicate && <p>duplicate</p>}
          {device.deviceId === '' && <button onClick={() => onChange({ ...plug })}>pick the plug</button>}
        </div>
      );
    },
  };
});

const plug = { provider: 'custom', deviceId: 'plug', part: 'main', start: { action: 'on', args: {} }, end: null };
const fitting = toGraph({ devices: [plug], healthMonitoring: false });
const bridge = { current: null as EditorState | null };
const onNotFitting = vi.fn();

const show = () =>
  render(
    <TestWrapper
      initialRoute="/"
      routes={
        <Route path="/" element={<SimpleFlowWizard owner={OWNER} bridge={bridge} onNotFitting={onNotFitting} />} />
      }
    />,
  );

beforeEach(() => {
  state.canvas = fitting;
  state.isFetching = false;
  state.save.mockReset().mockResolvedValue({});
  onNotFitting.mockReset();
  bridge.current = null;
});

describe('SimpleFlowWizard', () => {
  it('changes and saves nothing while the flow is view-only', () => {
    render(
      <TestWrapper
        initialRoute="/"
        routes={
          <Route
            path="/"
            element={
              <FlowEditSessionContext.Provider value={{ readOnly: true } as FlowEditSessionContextType}>
                <SimpleFlowWizard owner={OWNER} bridge={bridge} onNotFitting={onNotFitting} />
              </FlowEditSessionContext.Provider>
            }
          />
        }
      />,
    );
    expect(screen.getByText('device plug (view only)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add device' })).toBeDisabled();
    expect(screen.getByRole('checkbox')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });

  it('does not save the same device and part twice', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('button', { name: 'Add device' }));
    await user.click(screen.getByRole('button', { name: 'pick the plug' }));
    expect(screen.getByText('duplicate')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
  });

  it('shows the saved devices and health monitoring, and has nothing to save yet', () => {
    show();
    expect(screen.getByText('device plug')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    expect(bridge.current?.isDirty).toBe(false);
  });

  it('starts an empty flow with one empty device', () => {
    state.canvas = { nodes: [], edges: [] };
    show();
    expect(screen.getByText('device empty')).toBeInTheDocument();
  });

  it('saves the canonical graph, with the health monitoring that was switched on', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('checkbox', { name: /Mark the resource unhealthy/ }));
    expect(bridge.current?.isDirty).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(state.save).toHaveBeenCalledTimes(1));
    const saved = state.save.mock.calls[0][0] as typeof fitting;
    expect(saved.nodes.map((node) => node.type)).toContain('input.device.health-changed');
    // What was there keeps its ids.
    for (const node of fitting.nodes) expect(saved.nodes.map(({ id }) => id)).toContain(node.id);
  });

  it('has nothing to save when the stored devices come back in another order', () => {
    const endOnly = { ...plug, start: null, end: { action: 'off', args: {} } };
    const startOnly = { ...plug, deviceId: 'lamp' };
    const graph = toGraph({ devices: [endOnly, startOnly], healthMonitoring: false });
    state.canvas = { ...graph, nodes: [...graph.nodes].reverse() };
    show();
    expect(bridge.current?.isDirty).toBe(false);
  });

  it('has nothing to save for health monitoring without a device', async () => {
    state.canvas = { nodes: [], edges: [] };
    const user = userEvent.setup();
    show();
    await user.click(screen.getByRole('checkbox', { name: /Mark the resource unhealthy/ }));
    expect(bridge.current?.isDirty).toBe(false);
  });

  it('waits for the refetch before it hands a graph that does not fit over to the canvas', () => {
    state.isFetching = true;
    state.canvas = {
      ...fitting,
      nodes: [...fitting.nodes, { id: 'w', type: 'processing.wait', position: { x: 0, y: 0 }, data: {} }],
    };
    show();
    expect(onNotFitting).not.toHaveBeenCalled();
  });

  it('shows what the node checks found, once per node type and in plain words', () => {
    const [started, control] = fitting.nodes;
    state.canvas = {
      ...fitting,
      validationErrors: [
        { nodeId: control.id, field: 'deviceId', message: 'The device no longer exists.' },
        { nodeId: started.id, field: 'x', message: 'Odd.' },
      ],
    };
    show();
    expect(screen.getByText('Control device: The device no longer exists.')).toBeInTheDocument();
    expect(screen.getByText('Usage started: Odd.')).toBeInTheDocument();
  });

  it('hands a graph that does not fit over to the canvas, without touching it', () => {
    state.canvas = {
      ...fitting,
      nodes: [...fitting.nodes, { id: 'w', type: 'processing.wait', position: { x: 0, y: 0 }, data: {} }],
    };
    show();
    expect(onNotFitting).toHaveBeenCalled();
    expect(state.save).not.toHaveBeenCalled();
    expect(screen.queryByText('device plug')).toBeNull();
  });
});
