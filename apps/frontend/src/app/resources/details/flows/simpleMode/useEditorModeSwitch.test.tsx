import '@testing-library/jest-dom/vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fitsSimpleFlow, toGraph } from '@attraccess/application-models';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { EditorState } from '../editorBridge';
import { EditorModeDialogs } from './EditorModeDialogs';
import { useEditorModeSwitch } from './useEditorModeSwitch';

const OWNER = { kind: 'resource', resourceId: 5, flowId: 3 } as const;
const state = vi.hoisted(() => ({
  canvas: undefined as unknown,
  patch: vi.fn(),
  saveCanvas: vi.fn(),
  toastWarning: vi.fn(),
  toastApiError: vi.fn(),
}));

vi.mock('../../../../../components/toastProvider', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../components/toastProvider')>()),
  useToastMessage: () => ({
    warning: state.toastWarning,
    error: vi.fn(),
    success: vi.fn(),
    apiError: state.toastApiError,
  }),
}));

vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  getResourceFlowCanvas: () => Promise.resolve({ data: state.canvas }),
  useUpdateResourceFlow: () => ({ mutateAsync: state.patch }),
}));
vi.mock('../flowOwner', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../flowOwner')>()),
  useSaveFlowCanvas: () => ({ saveAsync: state.saveCanvas }),
  useFlowNodeSchemasQuery: () => ({
    data: [{ type: 'processing.wait', label: 'Wait' }],
  }),
}));

const wizardGraph = toGraph(
  {
    devices: [{ provider: 'custom', deviceId: 'plug', part: 'main', start: { action: 'on', args: {} }, end: null }],
    healthMonitoring: false,
  },
  undefined,
  {
    newId: (() => {
      let n = 0;
      return () => `id-${++n}`;
    })(),
  },
);
const withExtraNode = {
  ...wizardGraph,
  nodes: [
    ...wizardGraph.nodes,
    { id: 'w', type: 'processing.wait', position: { x: 0, y: 0 }, data: { label: 'Pause' } },
  ],
};

const bridge = { current: null as EditorState | null };

function Harness() {
  const modeSwitch = useEditorModeSwitch({ owner: OWNER, bridge, onChanged: vi.fn() });
  return (
    <>
      <button onClick={() => modeSwitch.request('simple')}>to simple</button>
      <button onClick={() => modeSwitch.request('advanced')}>to advanced</button>
      <EditorModeDialogs
        owner={OWNER}
        dialog={modeSwitch.dialog}
        onConfirm={modeSwitch.confirm}
        onCancel={modeSwitch.cancel}
      />
    </>
  );
}
const show = () => render(<TestWrapper initialRoute="/" routes={<Route path="/" element={<Harness />} />} />);

beforeEach(() => {
  state.patch.mockReset().mockResolvedValue({});
  state.saveCanvas.mockReset().mockResolvedValue({});
  state.toastApiError.mockReset();
  state.canvas = wizardGraph;
  bridge.current = { isDirty: false, save: vi.fn().mockResolvedValue(undefined) };
});

describe('switching the editor mode', () => {
  it('goes to simple at once when the graph fits', async () => {
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    await waitFor(() =>
      expect(state.patch).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 3 }, body: { editorMode: 'simple' } }),
    );
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(state.saveCanvas).not.toHaveBeenCalled();
  });

  it('lists what is removed, and saves the trimmed graph before it switches', async () => {
    state.canvas = withExtraNode;
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    expect(await screen.findByText("Wait 'Pause' is removed")).toBeInTheDocument();
    expect(state.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Remove and switch' }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledTimes(1));
    const saved = state.saveCanvas.mock.calls[0][0] as typeof wizardGraph;
    expect(saved.nodes.map((node) => node.id).sort()).toEqual(wizardGraph.nodes.map((node) => node.id).sort());
    expect(state.saveCanvas.mock.invocationCallOrder[0]).toBeLessThan(state.patch.mock.invocationCallOrder[0]);
  });

  it('changes nothing when the removal is cancelled', async () => {
    state.canvas = withExtraNode;
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(state.saveCanvas).not.toHaveBeenCalled();
    expect(state.patch).not.toHaveBeenCalled();
  });

  it.each(['simple', 'advanced'] as const)(
    'saves unsaved changes first on the way to %s, after asking',
    async (target) => {
      bridge.current = { isDirty: true, save: vi.fn().mockResolvedValue(undefined) };
      const user = userEvent.setup();
      show();
      await user.click(screen.getByText(`to ${target}`));
      expect(await screen.findByText('Save your changes first?')).toBeInTheDocument();
      expect(bridge.current.save).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Save and switch' }));
      await waitFor(() =>
        expect(state.patch).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 3 }, body: { editorMode: target } }),
      );
      expect(bridge.current.save).toHaveBeenCalled();
    },
  );

  it('offers to drop changes that cannot be saved, and switches without saving them', async () => {
    bridge.current = { isDirty: true, canSave: false, save: vi.fn().mockResolvedValue(undefined) };
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to advanced'));
    expect(await screen.findByText('Discard your changes?')).toBeInTheDocument();
    expect(state.patch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Discard and switch' }));
    await waitFor(() =>
      expect(state.patch).toHaveBeenCalledWith({
        path: { resourceId: 5, flowId: 3 },
        body: { editorMode: 'advanced' },
      }),
    );
    expect(bridge.current.save).not.toHaveBeenCalled();
  });

  it('changes nothing when the save-first question is cancelled', async () => {
    bridge.current = { isDirty: true, save: vi.fn().mockResolvedValue(undefined) };
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    await user.click(await screen.findByRole('button', { name: 'Cancel' }));
    expect(bridge.current.save).not.toHaveBeenCalled();
    expect(state.patch).not.toHaveBeenCalled();
  });

  it('stays advanced when saving the trimmed graph fails', async () => {
    state.canvas = withExtraNode;
    state.saveCanvas.mockRejectedValue(Object.assign(new Error('no'), { status: 500 }));
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    await user.click(await screen.findByRole('button', { name: 'Remove and switch' }));
    await waitFor(() => expect(state.saveCanvas).toHaveBeenCalled());
    expect(state.patch).not.toHaveBeenCalled();
    await waitFor(() => expect(state.toastApiError).toHaveBeenCalledTimes(1));
  });

  it('saves a trimmed graph that fits, with its settings back to what simple mode uses', async () => {
    const tweaked = {
      ...withExtraNode,
      nodes: withExtraNode.nodes.map((node) =>
        node.type === 'output.device.control'
          ? { ...node, data: { ...node.data, failureBehavior: 'log-and-continue' } }
          : node,
      ),
    };
    state.canvas = tweaked;
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to simple'));
    expect(await screen.findByText("Wait 'Pause' is removed")).toBeInTheDocument();
    expect(screen.getByText(/failure handling resets to the default/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove and switch' }));
    await waitFor(() => expect(state.patch).toHaveBeenCalledTimes(1));
    expect(fitsSimpleFlow(state.saveCanvas.mock.calls[0][0])).toBe(true);
  });

  it('keeps everything when the save before the switch fails, and leaves the message to the editor', async () => {
    bridge.current = {
      isDirty: true,
      save: vi.fn().mockRejectedValue(Object.assign(new Error('no'), { status: 500 })),
    };
    const user = userEvent.setup();
    show();
    await user.click(screen.getByText('to advanced'));
    await user.click(await screen.findByRole('button', { name: 'Save and switch' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(state.patch).not.toHaveBeenCalled();
    expect(state.toastApiError).not.toHaveBeenCalled();
  });
});
