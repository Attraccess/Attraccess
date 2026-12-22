import '@testing-library/jest-dom/vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Route } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ResourceFlowEditorPage } from './ResourceFlowEditorPage';
import { TestWrapper } from '../../../../../test-utils/wrappers';

const FLOW = { id: 3, name: 'Main flow', description: null, enabled: true };
const state = vi.hoisted(() => ({
  update: vi.fn(),
  request: vi.fn(),
  owner: undefined as unknown,
  query: undefined as unknown as { data: unknown; isError: boolean },
  resource: { type: 'machine' } as unknown,
}));

const api = vi.hoisted(() => ({
  status: vi.fn(),
  enter: vi.fn(),
  renew: vi.fn(),
  leave: vi.fn(),
  startTest: vi.fn(),
  cancelTest: vi.fn(),
}));
vi.mock('../editSession/flowEditSessionApi', () => ({
  flowEditSessionApi: () => api,
  flowEditSessionKey: () => ['edit-session'],
}));
const session = (isMine: boolean) => ({
  lease: isMine
    ? {
        holder: { userId: 1, displayName: 'Me' },
        startedAt: '2026-12-20T09:00:00.000Z',
        expiresAt: '2026-12-20T09:01:00.000Z',
        test: null,
      }
    : null,
  isMine,
  leaseMs: 60_000,
});

/** Edit mode, as after "Edit": the flow and its editor mode can be changed. */
async function startEditing(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: 'Edit' }));
  await screen.findByText('Flow paused while you edit');
}

vi.mock('../simpleMode/SimpleFlowWizard', () => ({
  SimpleFlowWizard: ({ onNotFitting }: { onNotFitting: () => void }) => (
    <div>
      wizard <button onClick={onNotFitting}>does not fit</button>
    </div>
  ),
}));
vi.mock('../simpleMode/useEditorModeSwitch', () => ({
  useEditorModeSwitch: () => ({
    dialog: null,
    isBusy: false,
    request: state.request,
    confirm: vi.fn(),
    cancel: vi.fn(),
  }),
}));
vi.mock('../FlowEditor', () => ({
  FlowEditor: ({ owner }: { owner: unknown }) => {
    state.owner = owner;
    return <div>editor</div>;
  },
}));
vi.mock('@attraccess/react-query-client', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/react-query-client')>()),
  useGetResourceFlow: () => state.query,
  useGetOneResourceById: () => ({ data: state.resource, isPending: state.resource === undefined }),
  useUpdateResourceFlow: () => ({ mutate: state.update, isPending: false }),
}));

function show() {
  return render(
    <TestWrapper
      initialRoute="/resources/5/flows/3"
      routes={<Route path="/resources/:id/flows/:flowId" element={<ResourceFlowEditorPage />} />}
    />,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  api.status.mockResolvedValue(session(false));
  api.enter.mockResolvedValue(session(true));
  api.leave.mockResolvedValue(session(false));
  state.query = { data: FLOW, isError: false };
  state.update.mockClear();
  state.request.mockClear();
  state.resource = { type: 'machine' };
});

describe('ResourceFlowEditorPage', () => {
  it('edits that one flow, with its name, switch and details in the header and a way back', async () => {
    const user = userEvent.setup();
    show();

    expect(screen.getByRole('heading', { name: 'Main flow' })).toBeInTheDocument();
    expect(state.owner).toEqual({ kind: 'resource', resourceId: 5, flowId: 3 });
    await user.click(screen.getByRole('switch', { name: 'Enabled' }));
    expect(state.update).toHaveBeenCalledWith({ path: { resourceId: 5, flowId: 3 }, body: { enabled: false } });
    expect(screen.getByRole('button', { name: 'Edit details' })).toBeInTheDocument();
  });

  it('says so and links to the list when the flow cannot be loaded', () => {
    state.query = { data: undefined, isError: true };
    show();

    expect(screen.getByText(/This flow could not be loaded\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to the flows' })).toHaveAttribute('href', '/resources/5/flows');
    expect(screen.queryByText('editor')).toBeNull();
  });

  it('opens the flow view-only, and pauses it only once Edit is chosen', async () => {
    state.query = { data: { ...FLOW, editorMode: 'simple', stopped: null }, isError: false };
    const user = userEvent.setup();
    show();

    expect(await screen.findByText('View only')).toBeInTheDocument();
    // Switching the editor mode may save the flow, which only edit mode may.
    expect(screen.getByRole('switch', { name: 'Advanced' })).toBeDisabled();
    expect(api.enter).not.toHaveBeenCalled();

    await startEditing(user);
    expect(api.enter).toHaveBeenCalledOnce();
    expect(screen.getByRole('switch', { name: 'Advanced' })).toBeEnabled();
  });

  describe('simple mode', () => {
    it('shows neither the wizard nor the canvas until the resource is known', () => {
      state.query = { data: { ...FLOW, editorMode: 'simple', stopped: null }, isError: false };
      state.resource = undefined;
      show();

      expect(screen.queryByText('wizard')).toBeNull();
      expect(screen.queryByText('editor')).toBeNull();
    });

    it('shows the wizard of a simple flow of a machine, with the Advanced switch off', async () => {
      state.query = { data: { ...FLOW, editorMode: 'simple', stopped: null }, isError: false };
      const user = userEvent.setup();
      show();

      expect(screen.getByText('wizard')).toBeInTheDocument();
      expect(screen.queryByText('editor')).toBeNull();
      await startEditing(user);
      const advanced = screen.getByRole('switch', { name: 'Advanced' });
      expect(advanced).not.toBeChecked();
      await user.click(advanced);
      expect(state.request).toHaveBeenCalledWith('advanced');
    });

    it('shows the canvas of an advanced flow, with the Advanced switch on', async () => {
      state.query = { data: { ...FLOW, editorMode: 'advanced', stopped: null }, isError: false };
      const user = userEvent.setup();
      show();

      expect(screen.getByText('editor')).toBeInTheDocument();
      await startEditing(user);
      await user.click(screen.getByRole('switch', { name: 'Advanced' }));
      expect(state.request).toHaveBeenCalledWith('simple');
    });

    it('has no switch and no wizard for a door', () => {
      state.resource = { type: 'door' };
      state.query = { data: { ...FLOW, editorMode: 'advanced', stopped: null }, isError: false };
      show();

      expect(screen.getByText('editor')).toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: 'Advanced' })).toBeNull();
    });

    it('opens the canvas at once for a stored graph that does not fit, and moves the flow to advanced', async () => {
      state.query = { data: { ...FLOW, editorMode: 'simple', stopped: null }, isError: false };
      const user = userEvent.setup();
      show();

      await user.click(screen.getByRole('button', { name: 'does not fit' }));
      expect(screen.getByText('editor')).toBeInTheDocument();
      expect(screen.queryByText('wizard')).toBeNull();
      expect(state.update).toHaveBeenCalledWith({
        path: { resourceId: 5, flowId: 3 },
        body: { editorMode: 'advanced' },
      });
      expect(await screen.findByText('This flow is shown on the canvas')).toBeInTheDocument();
    });

    it('opens a stopped flow on the canvas, for its repair', () => {
      state.query = { data: { ...FLOW, editorMode: 'simple', stopped: { problemCount: 1 } }, isError: false };
      show();

      expect(screen.getByText('editor')).toBeInTheDocument();
      expect(screen.queryByRole('switch', { name: 'Advanced' })).toBeNull();
    });
  });
});
