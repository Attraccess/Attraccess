import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { FlowEditSessionDto, FlowTestStateDto } from '@attraccess/react-query-client';
import { TestWrapper } from '../../../../../test-utils/wrappers';
import { useFlowEditSessionState } from './useFlowEditSessionState';

const api = vi.hoisted(() => ({
  status: vi.fn(),
  enter: vi.fn(),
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
