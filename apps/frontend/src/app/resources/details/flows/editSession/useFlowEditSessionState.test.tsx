import { act, cleanup, renderHook, screen, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { FlowEditSessionDto, FlowTestStateDto } from '@attraccess/react-query-client';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import { flowCanvasKey } from './flowCanvasKey';
import { useFlowEditSessionState } from './useFlowEditSessionState';

const api = vi.hoisted(() => ({
  status: vi.fn(),
  enter: vi.fn(),
  renew: vi.fn(),
  leave: vi.fn(),
  startTest: vi.fn(),
  cancelTest: vi.fn(),
}));
vi.mock('./flowEditSessionApi', () => ({ flowEditSessionApi: () => api, flowEditSessionKey: () => ['edit-session'] }));

const owner = { kind: 'resource' as const, resourceId: 7, flowId: 3 };
const armed: FlowTestStateDto = {
  id: 'test-1',
  startedAt: '2026-12-20T09:05:00.000Z',
  expiresAt: '2099-12-20T09:15:00.000Z',
  targetNodeId: 'node-2',
  claimedAt: null,
  finishedAt: null,
  failed: false,
} as FlowTestStateDto;
const mine = (test: FlowTestStateDto | null = null): FlowEditSessionDto => ({
  lease: {
    holder: { userId: 1, displayName: 'Me' },
    startedAt: '2026-12-20T09:05:00.000Z',
    expiresAt: '2099-12-20T09:06:00.000Z',
    test,
  },
  isMine: true,
  leaseMs: 60_000,
});
const apiError = (code: string) => Object.assign(new Error(code), { status: 409, body: { code } });
const draft = { nodes: [], edges: [] };

function wrapper({ children }: PropsWithChildren) {
  return <TestWrapper>{children}</TestWrapper>;
}

async function editingSession() {
  const hook = renderHook(() => useFlowEditSessionState(owner), { wrapper });
  await waitFor(() => expect(hook.result.current.mode).toBe('view'));
  await act(() => hook.result.current.enter());
  expect(hook.result.current.mode).toBe('edit');
  return hook;
}

beforeEach(() => {
  vi.clearAllMocks();
  act(() => useTranslationState.getState().setLanguage('en'));
  api.status.mockResolvedValue({ lease: null, isMine: false, leaseMs: 60_000 });
  api.enter.mockResolvedValue(mine());
  api.renew.mockResolvedValue(mine());
  api.leave.mockResolvedValue({ lease: null, isMine: false, leaseMs: 60_000 });
});

afterEach(cleanup);

describe('useFlowEditSessionState tests', () => {
  it('sends the draft with the chosen node and keeps the armed test', async () => {
    api.startTest.mockResolvedValue(mine(armed));
    const { result } = await editingSession();

    await act(() => result.current.startTest(draft, 'node-2'));

    expect(api.startTest).toHaveBeenCalledWith({ nodes: [], edges: [], targetNodeId: 'node-2' });
    expect(result.current.test).toEqual(armed);
    expect(result.current.lastTest).toEqual(armed);
    expect(result.current.isStartingTest).toBe(false);
  });

  it('sends no target for a whole-flow test', async () => {
    api.startTest.mockResolvedValue(mine({ ...armed, targetNodeId: null } as FlowTestStateDto));
    const { result } = await editingSession();

    await act(() => result.current.startTest(draft));

    expect(api.startTest).toHaveBeenCalledWith({ nodes: [], edges: [] });
  });

  it('leaves edit mode when the server says this page no longer edits', async () => {
    api.startTest.mockRejectedValue(apiError('FLOW_NOT_IN_EDIT_MODE'));
    const { result } = await editingSession();

    await act(() => result.current.startTest(draft));

    expect(result.current.mode).not.toBe('edit');
    expect(result.current.isStartingTest).toBe(false);
  });

  it('stays in edit mode when starting a test fails for another reason', async () => {
    api.startTest.mockRejectedValue(Object.assign(new Error('Bad'), { status: 400, body: { code: 'BAD' } }));
    const { result } = await editingSession();

    await act(() => result.current.startTest(draft));

    expect(result.current.mode).toBe('edit');
  });

  it('stops an armed test', async () => {
    api.startTest.mockResolvedValue(mine(armed));
    api.cancelTest.mockResolvedValue(mine());
    const { result } = await editingSession();
    await act(() => result.current.startTest(draft));

    await act(() => result.current.cancelTest());

    expect(api.cancelTest).toHaveBeenCalled();
    await waitFor(() => expect(result.current.test).toBeNull());
  });
});

describe('useFlowEditSessionState and the saved canvas', () => {
  const canvas = vi.fn();
  /** The session, and the saved canvas as an editor on the page reads it. */
  function useSessionAndCanvas() {
    const session = useFlowEditSessionState(owner);
    const { data } = useQuery({ queryKey: flowCanvasKey(owner), queryFn: canvas });
    return { session, canvas: data as { version: number } | undefined, client: useQueryClient() };
  }

  beforeEach(() => {
    canvas.mockReset();
    canvas.mockResolvedValueOnce({ version: 1 }).mockResolvedValue({ version: 2 });
  });

  it('fetches the saved canvas again before editing starts, so a save of someone else is not overwritten', async () => {
    const { result } = renderHook(useSessionAndCanvas, { wrapper });
    await waitFor(() => expect(result.current.canvas).toEqual({ version: 1 }));
    await waitFor(() => expect(result.current.session.mode).toBe('view'));
    const revision = result.current.session.canvasRevision;

    await act(() => result.current.session.enter());

    expect(canvas).toHaveBeenCalledTimes(2);
    expect(result.current.canvas).toEqual({ version: 2 });
    expect(result.current.session.canvasRevision).toBe(revision + 1);
    expect(result.current.session.mode).toBe('edit');
  });

  it('fetches the saved canvas again once someone else stops editing', async () => {
    api.status.mockResolvedValue({
      lease: { holder: { userId: 2, displayName: 'Ada' }, startedAt: armed.startedAt, expiresAt: armed.expiresAt },
      isMine: false,
      leaseMs: 90_000,
    });
    const { result } = renderHook(useSessionAndCanvas, { wrapper });
    await waitFor(() => expect(result.current.session.mode).toBe('locked'));
    await waitFor(() => expect(result.current.canvas).toEqual({ version: 1 }));

    api.status.mockResolvedValue({ lease: null, isMine: false, leaseMs: 90_000 });
    await act(() => result.current.client.refetchQueries({ queryKey: ['edit-session'] }));

    await waitFor(() => expect(result.current.canvas).toEqual({ version: 2 }));
    expect(result.current.session.mode).toBe('view');
  });
});

describe('useFlowEditSessionState heartbeat', () => {
  const showPage = () => act(() => void document.dispatchEvent(new Event('visibilitychange')));

  it('renews at once when the page is shown again', async () => {
    await editingSession();
    expect(api.enter).toHaveBeenCalledTimes(1);
    expect(api.renew).not.toHaveBeenCalled();

    await showPage();

    expect(api.renew).toHaveBeenCalledOnce();
    expect(api.enter).toHaveBeenCalledTimes(1);
  });

  it('shows the flow view-only when the page comes back from the back/forward cache after leaving', async () => {
    const { result } = await editingSession();
    act(() => void window.dispatchEvent(new Event('pagehide')));
    expect(api.leave).toHaveBeenCalledWith({ keepalive: true });

    api.renew.mockRejectedValue(apiError('FLOW_NOT_IN_EDIT_MODE'));
    const pageShow = Object.assign(new Event('pageshow'), { persisted: true });
    act(() => void window.dispatchEvent(pageShow));

    await waitFor(() => expect(result.current.mode).toBe('view'));
    expect(api.renew).toHaveBeenCalledOnce();
    expect(api.enter).toHaveBeenCalledTimes(1);
  });

  it('waits for a renewal on its way before it leaves, so the renewal cannot pause the flow again', async () => {
    const { result } = await editingSession();
    let finishRenewal: (status: FlowEditSessionDto) => void = () => undefined;
    api.renew.mockImplementationOnce(() => new Promise((resolve) => (finishRenewal = resolve)));
    await showPage();

    let left = false;
    const leaving = act(() => result.current.leave().then(() => void (left = true)));
    await act(() => Promise.resolve());
    expect(api.leave).not.toHaveBeenCalled();
    expect(left).toBe(false);

    finishRenewal(mine());
    await leaving;
    expect(api.leave).toHaveBeenCalledOnce();
    expect(result.current.mode).toBe('view');
  });

  it('starts no renewal while a save is on its way, and goes on renewing after a refused save', async () => {
    const { result } = await editingSession();
    await act(() => result.current.beforeSave());
    await showPage();
    expect(api.renew).not.toHaveBeenCalled();

    act(() => result.current.onSaveFailed(Object.assign(new Error('Bad'), { status: 400, body: { code: 'BAD' } })));
    await showPage();
    expect(api.renew).toHaveBeenCalledOnce();
    expect(result.current.mode).toBe('edit');
  });

  it('shows the flow view-only once the lease ran out because renewals did not get through', async () => {
    // Installed before edit mode starts, so its timers are fake too; time also passes by itself for `waitFor`.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await editingSession();
      api.renew.mockRejectedValue(new TypeError('Failed to fetch'));
      // Renewals every 15 s fail; the lease granted on entering lasts 60 s.
      await act(() => vi.advanceTimersByTimeAsync(45_000));
      expect(api.renew).toHaveBeenCalledTimes(3);
      expect(result.current.mode).toBe('edit');

      await act(() => vi.advanceTimersByTimeAsync(15_000));
      expect(result.current.readOnly).toBe(true);
      expect(result.current.mode).not.toBe('edit');
      expect(await screen.findByText('Editing ended')).toBeInTheDocument();
      // Should a renewal have got through after all, the flow is not left paused.
      expect(api.leave).toHaveBeenCalledWith({ keepalive: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it('waits for a renewal on its way when the lease runs out, and keeps editing when it gets through', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await editingSession();
      let finishRenewal: (status: FlowEditSessionDto) => void = () => undefined;
      api.renew
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockImplementationOnce(() => new Promise((resolve) => (finishRenewal = resolve)));
      // The third renewal (at 45 s) is still on its way when the lease of 60 s runs out.
      await act(() => vi.advanceTimersByTimeAsync(70_000));
      expect(api.renew).toHaveBeenCalledTimes(3);
      expect(result.current.mode).toBe('edit');

      await act(async () => finishRenewal(mine()));
      await act(() => vi.advanceTimersByTimeAsync(5_000));
      expect(result.current.mode).toBe('edit');
      expect(api.leave).not.toHaveBeenCalled();
      expect(screen.queryByText('Editing ended')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('says why editing ended when a renewal on its way is refused after the lease ran out', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await editingSession();
      let refuseRenewal: (error: unknown) => void = () => undefined;
      api.renew
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockImplementationOnce(() => new Promise((_, reject) => (refuseRenewal = reject)));
      await act(() => vi.advanceTimersByTimeAsync(70_000));
      expect(result.current.mode).toBe('edit');

      await act(async () => refuseRenewal(apiError('FLOW_NOT_IN_EDIT_MODE')));
      expect(result.current.mode).not.toBe('edit');
      expect(await screen.findByText('Editing ended')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not end edit mode when the lease runs out while a save is on its way', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await editingSession();
      await act(() => result.current.beforeSave());
      await act(() => vi.advanceTimersByTimeAsync(75_000));
      // The save decides: it ends edit mode, or its refusal does.
      expect(result.current.mode).toBe('edit');
      expect(api.renew).not.toHaveBeenCalled();
      expect(api.leave).not.toHaveBeenCalled();
      expect(screen.queryByText('Editing ended')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('releases the lease when a renewal gets through after edit mode ended', async () => {
    const { result } = await editingSession();
    let finishRenewal: (status: FlowEditSessionDto) => void = () => undefined;
    api.renew.mockImplementationOnce(() => new Promise((resolve) => (finishRenewal = resolve)));
    await showPage();
    api.startTest.mockRejectedValue(apiError('FLOW_NOT_IN_EDIT_MODE'));
    await act(() => result.current.startTest(draft));
    expect(result.current.mode).not.toBe('edit');

    await act(async () => finishRenewal(mine()));

    expect(api.leave).toHaveBeenCalledWith({ keepalive: true });
  });

  it('keeps editing while renewals get through, beyond the first lease', async () => {
    // Installed before edit mode starts, so its timers are fake too; time also passes by itself for `waitFor`.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { result } = await editingSession();
      await act(() => vi.advanceTimersByTimeAsync(120_000));
      expect(api.renew).toHaveBeenCalledTimes(8);
      expect(result.current.mode).toBe('edit');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['FLOW_NOT_IN_EDIT_MODE', 'FLOW_EDITED_BY_OTHER'])(
    'shows the flow view-only at once when a save is refused with %s',
    async (code) => {
      const { result } = await editingSession();
      await act(() => result.current.beforeSave());

      act(() => result.current.onSaveFailed(apiError(code)));

      expect(result.current.mode).not.toBe('edit');
      expect(result.current.readOnly).toBe(true);
    },
  );
});
