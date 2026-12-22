import '@testing-library/jest-dom/vitest';
import { useMemo, useRef } from 'react';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { FlowEditSessionDto } from '@attraccess/react-query-client';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import type { EditorState } from '../editorBridge';
import { FlowEditSessionContext } from './flowEditSessionContext';
import { FlowEditModeBar } from './FlowEditModeBar';
import { EDIT_HEARTBEAT_MS, useFlowEditSessionState, VIEW_POLL_MS } from './useFlowEditSessionState';

const api = vi.hoisted(() => ({
  status: vi.fn(),
  enter: vi.fn(),
  renew: vi.fn(),
  leave: vi.fn(),
  startTest: vi.fn(),
  cancelTest: vi.fn(),
}));
const state = vi.hoisted(() => ({ dirty: false, discarded: vi.fn() }));
vi.mock('./flowEditSessionApi', () => ({ flowEditSessionApi: () => api, flowEditSessionKey: () => ['edit-session'] }));

const nobody: FlowEditSessionDto = { lease: null, isMine: false, leaseMs: 60_000 };
const lease = (isMine: boolean, displayName = 'Me'): FlowEditSessionDto => ({
  lease: {
    holder: { userId: isMine ? 1 : 2, displayName },
    startedAt: '2026-12-20T09:05:00.000Z',
    expiresAt: '2026-12-20T09:06:00.000Z',
    test: null,
  },
  isMine,
  leaseMs: 60_000,
});
const conflict = () =>
  Object.assign(new Error('Conflict'), {
    status: 409,
    body: {
      code: 'FLOW_EDITED_BY_OTHER',
      holder: { userId: 2, displayName: 'Ada Lovelace' },
      since: '2026-12-20T09:05:00.000Z',
    },
  });

/** The page around the bar: the session, an editor below it, and whether that editor may change the flow. */
function Page() {
  const owner = useMemo(() => ({ kind: 'resource' as const, resourceId: 7, flowId: 3 }), []);
  const session = useFlowEditSessionState(owner);
  const bridge = useRef<EditorState | null>(null);
  bridge.current = {
    get isDirty() {
      return state.dirty;
    },
    save: vi.fn(),
  };
  return (
    <FlowEditSessionContext.Provider value={session}>
      <FlowEditModeBar bridge={bridge} onDiscarded={state.discarded} />
      <p>{session.readOnly ? 'canvas read-only' : 'canvas editable'}</p>
    </FlowEditSessionContext.Provider>
  );
}

function show() {
  return render(<TestWrapper initialRoute="/flow">{<Page />}</TestWrapper>);
}

const editButton = () => screen.queryByRole('button', { name: 'Edit' });

beforeEach(() => {
  vi.clearAllMocks();
  act(() => useTranslationState.getState().setLanguage('en'));
  state.dirty = false;
  api.status.mockResolvedValue(nobody);
  api.enter.mockResolvedValue(lease(true));
  api.renew.mockResolvedValue(lease(true));
  api.leave.mockResolvedValue(nobody);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('FlowEditModeBar', () => {
  it('opens a flow view-only, with an Edit button', async () => {
    show();
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(screen.getByText(/while you edit and stay on this page, the flow is paused/)).toBeInTheDocument();
    expect(editButton()).toBeInTheDocument();
    expect(screen.getByText('canvas read-only')).toBeInTheDocument();
    expect(api.enter).not.toHaveBeenCalled();
  });

  it('enters edit mode on Edit and says that the flow is paused', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(api.enter).toHaveBeenCalledOnce();
    expect(await screen.findByText('Flow paused while you edit')).toBeInTheDocument();
    expect(screen.getByText('canvas editable')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Stop editing' })).toBeInTheDocument();
  });

  it('renews the lease every 15 s while editing, and leaves edit mode when the page goes away', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const view = show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await screen.findByText('Flow paused while you edit');
    expect(api.enter).toHaveBeenCalledTimes(1);

    await act(() => vi.advanceTimersByTimeAsync(EDIT_HEARTBEAT_MS));
    expect(api.renew).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(EDIT_HEARTBEAT_MS));
    expect(api.renew).toHaveBeenCalledTimes(2);
    expect(api.enter).toHaveBeenCalledTimes(1);

    view.unmount();
    expect(api.leave).toHaveBeenCalledWith({ keepalive: true });
  });

  it('leaves edit mode at once on pagehide', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await screen.findByText('Flow paused while you edit');

    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    expect(api.leave).toHaveBeenCalledWith({ keepalive: true });
  });

  it('moves focus to the button of the new mode, so it does not fall back to the page', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Stop editing' })).toHaveFocus());

    await user.click(screen.getByRole('button', { name: 'Stop editing' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Edit' })).toHaveFocus());
  });

  it('stops editing without asking when nothing changed', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Stop editing' }));

    expect(api.leave).toHaveBeenCalledWith();
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(state.discarded).not.toHaveBeenCalled();
  });

  it('asks before it stops editing with unsaved changes, and throws them away only once confirmed', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    state.dirty = true;
    await user.click(await screen.findByRole('button', { name: 'Stop editing' }));

    expect(await screen.findByText('Discard your changes?')).toBeInTheDocument();
    expect(api.leave).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    await waitFor(() => expect(screen.queryByText('Discard your changes?')).toBeNull());
    expect(screen.getByText('Flow paused while you edit')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Stop editing' }));
    await user.click(await screen.findByRole('button', { name: 'Discard and stop editing' }));
    expect(state.discarded).toHaveBeenCalledOnce();
    expect(api.leave).toHaveBeenCalledOnce();
    expect(await screen.findByText('View only')).toBeInTheDocument();
  });

  it('asks before Edit replaces unsaved changes left on the page with the saved flow', async () => {
    const user = userEvent.setup();
    state.dirty = true;
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(await screen.findByText('Replace your unsaved changes?')).toBeInTheDocument();
    expect(api.enter).not.toHaveBeenCalled();
    expect(state.discarded).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Replace and edit' }));
    expect(await screen.findByText('Flow paused while you edit')).toBeInTheDocument();
    expect(api.enter).toHaveBeenCalledOnce();
    // The unsaved changes are really replaced: the editor starts again from the saved flow.
    expect(state.discarded).toHaveBeenCalledOnce();
  });

  it('keeps the unsaved changes when "Replace and edit" is refused because someone else took the flow', async () => {
    api.enter.mockRejectedValue(conflict());
    const user = userEvent.setup();
    state.dirty = true;
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await user.click(await screen.findByRole('button', { name: 'Replace and edit' }));

    expect(await screen.findByText('Being edited')).toBeInTheDocument();
    expect(api.enter).toHaveBeenCalledOnce();
    expect(state.discarded).not.toHaveBeenCalled();
    expect(screen.getByText('canvas read-only')).toBeInTheDocument();
  });

  it('shows who else edits the flow, without an Edit button', async () => {
    api.status.mockResolvedValue(lease(false, 'Ada Lovelace'));
    show();

    expect(await screen.findByText('Being edited')).toBeInTheDocument();
    expect(
      screen.getByText(/Ada Lovelace has been editing this flow since \d\d:\d\d\. It is paused/),
    ).toBeInTheDocument();
    expect(editButton()).toBeNull();
    expect(screen.getByText('canvas read-only')).toBeInTheDocument();
  });

  it('shows who edits the flow when entering edit mode is refused with 409', async () => {
    api.enter.mockRejectedValue(conflict());
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));

    expect(await screen.findByText('Being edited')).toBeInTheDocument();
    expect(screen.getByText(/Ada Lovelace has been editing this flow since/)).toBeInTheDocument();
    expect(editButton()).toBeNull();
    expect(screen.getByText('canvas read-only')).toBeInTheDocument();
  });

  it('asks again who edits the flow while it is shown view-only', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    show();
    await screen.findByText('View only');
    expect(api.status).toHaveBeenCalledTimes(1);

    api.status.mockResolvedValue(lease(false, 'Ada Lovelace'));
    await act(() => vi.advanceTimersByTimeAsync(VIEW_POLL_MS));
    expect(api.status).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Being edited')).toBeInTheDocument();
  });

  it('goes back to view-only when a renewal finds that someone else holds the flow now', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await screen.findByText('Flow paused while you edit');

    api.renew.mockRejectedValue(conflict());
    await act(() => vi.advanceTimersByTimeAsync(EDIT_HEARTBEAT_MS));
    expect(await screen.findByText('Being edited')).toBeInTheDocument();
    expect(screen.getByText('canvas read-only')).toBeInTheDocument();
  });

  it('goes back to view-only when a renewal finds the lease released, and never takes a new one', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    show();
    await user.click(await screen.findByRole('button', { name: 'Edit' }));
    await screen.findByText('Flow paused while you edit');

    api.status.mockResolvedValue(nobody);
    api.renew.mockRejectedValue(
      Object.assign(new Error('Conflict'), { status: 409, body: { code: 'FLOW_NOT_IN_EDIT_MODE' } }),
    );
    await act(() => vi.advanceTimersByTimeAsync(EDIT_HEARTBEAT_MS));
    expect(await screen.findByText('View only')).toBeInTheDocument();
    expect(api.enter).toHaveBeenCalledTimes(1);
  });
});
