import '@testing-library/jest-dom/vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { toGraph } from '@attraccess/application-models';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { EditorState } from '../editorBridge';
import { SimpleFlowWizard } from './SimpleFlowWizard';
import { FlowEditSessionContext, type FlowEditSessionContextType } from '../editSession/flowEditSessionContext';

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const state = vi.hoisted(() => ({
  canvas: undefined as unknown,
  save: vi.fn(),
  isFetching: false,
  motion: 'full' as 'full' | 'off',
}));

vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useMotionLevel: () => ({ setting: state.motion, level: state.motion, setSetting: () => undefined }),
}));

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

const show = (route = '/') =>
  render(
    <TestWrapper
      initialRoute={route}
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

  describe('a link to a node (?node=)', () => {
    const other = { ...plug, deviceId: 'lamp' };
    const twoDevices = toGraph({ devices: [plug, other], healthMonitoring: true });
    const idOf = (type: string, deviceId: string) =>
      twoDevices.nodes.find(
        ({ type: kind, data }) => kind === type && (data as { deviceId?: string }).deviceId === deviceId,
      )?.id as string;
    const cardOf = (deviceId: string) => screen.getByText(`device ${deviceId}`).parentElement?.parentElement;
    const scrollIntoView = vi.fn();
    const original = Element.prototype.scrollIntoView;

    beforeEach(() => {
      state.canvas = twoDevices;
      state.motion = 'full';
      scrollIntoView.mockReset();
      Element.prototype.scrollIntoView = scrollIntoView;
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
      vi.useRealTimers();
    });

    it('scrolls to the card of a control node and rings it, without changing the form', async () => {
      show(`/?node=${encodeURIComponent(idOf('output.device.control', 'lamp'))}`);

      await waitFor(() => expect(cardOf('lamp')).toHaveAttribute('data-located', 'true'));
      expect(cardOf('plug')).not.toHaveAttribute('data-located');
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
      expect(scrollIntoView.mock.contexts[0]).toBe(cardOf('lamp'));
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('scrolls at once without motion, and takes the ring away after about 3 seconds', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      state.motion = 'off';
      show(`/?node=${encodeURIComponent(idOf('output.device.control', 'plug'))}`);

      await waitFor(() => expect(cardOf('plug')).toHaveAttribute('data-located', 'true'));
      expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'auto', block: 'center' });
      act(() => void vi.advanceTimersByTime(3100));
      expect(cardOf('plug')).not.toHaveAttribute('data-located');
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('rings the first card of the device for a health node', async () => {
      show(`/?node=${encodeURIComponent(idOf('input.device.health-changed', 'lamp'))}`);

      await waitFor(() => expect(cardOf('lamp')).toHaveAttribute('data-located', 'true'));
      expect(screen.getByRole('checkbox')).toBeChecked();
      expect(screen.getByRole('checkbox').closest('[data-located]')).toBeNull();
      expect(screen.getByRole('button', { name: 'Save' })).toBeDisabled();
    });

    it('tells once that a node is not in the flow, and opens the wizard as usual', async () => {
      show('/?node=gone');

      expect(await screen.findByText('The linked node is no longer in this flow.')).toBeInTheDocument();
      expect(screen.getAllByText('The linked node is no longer in this flow.')).toHaveLength(1);
      expect(screen.getByText('device plug')).toBeInTheDocument();
      expect(scrollIntoView).not.toHaveBeenCalled();
    });

    it('tells it for a node the wizard has no card for', async () => {
      const trigger = twoDevices.nodes.find(({ type }) => type === 'input.resource.usage.started')?.id as string;
      show(`/?node=${trigger}`);

      expect(await screen.findByText('The linked node is no longer in this flow.')).toBeInTheDocument();
    });
  });
});
