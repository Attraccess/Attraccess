import type { ReactNode } from 'react';
import { act, cleanup, renderHook } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@attraccess/react-query-client';
import { useQrCodeAction } from './useQrCodeAction';
const state = vi.hoisted(() => ({
  bothCallbacks: (options: unknown, callbacks: unknown, variables: unknown) => {
    // Mirrors TanStack: the hook-level callbacks run first, then the per-call ones.
    type Callbacks = {
      onSuccess?: (data: unknown, v: unknown) => void;
      onError?: (error: unknown, v: unknown) => void;
    };
    const [hook, call] = [options as Callbacks | undefined, callbacks as Callbacks | undefined];
    return {
      onSuccess: (data: unknown, _variables?: unknown) => {
        hook?.onSuccess?.(data, variables);
        call?.onSuccess?.(data, variables);
      },
      onError: (error: unknown) => {
        hook?.onError?.(error, variables);
        call?.onError?.(error, variables);
      },
    };
  },
  navigate: vi.fn(),
  /** What the duration estimate dialog answers: undefined = not required, null = cancelled. */
  estimate: undefined as number | null | undefined,
  start: vi.fn(),
  end: vi.fn(),
  invalidate: vi.fn(),
  reset: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  error: vi.fn(),
  callbacks: {} as Record<
    string,
    {
      onSuccess: (data: unknown, variables: { body: { forceTakeOver: boolean } }) => void;
      onError: (error: Error) => void;
    }
  >,
}));
vi.mock('react-router-dom', async (original) => ({
  ...(await original<typeof import('react-router-dom')>()),
  useNavigate: () => state.navigate,
}));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: state.invalidate, resetQueries: state.reset }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError, error: state.error }),
}));
// The forms of a QR start have their own tests, with the real hooks (useQrCodeAction.forms.test.tsx).
vi.mock('./readQrStartKind', () => ({ readQrStartKind: async () => null }));
vi.mock('../forms/hooks/useResourceFormsSubmission', () => ({
  useResourceFormsSubmission: () => ({
    requestForms: vi.fn(),
    modal: null,
    clearFormsDraft: vi.fn(),
    reportLoadFailed: vi.fn(),
  }),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ user: { id: 1 } }) }));
vi.mock('../usage/hooks/useSessionDurationEstimate', () => ({
  useSessionDurationEstimate: () => ({ ask: async () => state.estimate, dialog: null, required: false }),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ApiError: (await original<typeof import('@attraccess/react-query-client')>()).ApiError,
  useResourceUsageStartBlockedKey: 'start-blocked',
  // The shared start hook passes onSuccess/onError at hook level and plugin handling per call.
  useResourceUsageStartSession: (_mutationKey: unknown, options: unknown) => ({
    mutate: (variables: unknown, callbacks: unknown) => {
      state.callbacks.start = state.bothCallbacks(options, callbacks, variables);
      state.start(variables);
    },
    isPending: false,
  }),
  useResourceUsageEndSession: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.end = state.bothCallbacks(callbacks, undefined, { path: { resourceId: 7 }, body: {} });
    return { mutateAsync: async (sent: unknown) => state.end(sent) };
  },
  UseResourceUsageGetActiveSessionKeyFn: (params: unknown) => ['active', params],
  UseResourceUsageGetHistoryKeyFn: (params: unknown) => ['history', params],
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.callbacks = {};
  state.estimate = undefined;
});
afterEach(cleanup);
async function setup(action?: string) {
  let view!: ReturnType<typeof renderHook<ReturnType<typeof useQrCodeAction>, unknown>>;
  // The start asks for the duration estimate first, so it runs a microtask after the link is read.
  await act(async () => {
    view = renderHook(() => useQrCodeAction({ resourceId: 7 }), {
      wrapper: ({ children }: { children: ReactNode }) => (
        <MemoryRouter initialEntries={[`/resources/7${action ? `?action=${action}` : ''}`]}>{children}</MemoryRouter>
      ),
    });
  });
  return view;
}
it.each(['start', 'startAndTakeover', 'stop', 'view', 'unknown'])(
  'executes the %s link once and removes its URL action',
  async (action) => {
    const { rerender } = await setup(action);
    expect(state.navigate).toHaveBeenCalledWith('/resources/7', { replace: true });
    rerender();
    expect(state.navigate).toHaveBeenCalledOnce();
    if (action === 'start' || action === 'startAndTakeover')
      expect(state.start).toHaveBeenCalledExactlyOnceWith({
        path: { resourceId: 7 },
        body: { notes: '-- by QR-Code --', forceTakeOver: action === 'startAndTakeover' },
      });
    else expect(state.start).not.toHaveBeenCalled();
    if (action === 'stop')
      expect(state.end).toHaveBeenCalledExactlyOnceWith({
        path: { resourceId: 7 },
        body: { notes: '-- by QR-Code --' },
      });
    else expect(state.end).not.toHaveBeenCalled();
  },
);
it('does nothing without an action', async () => {
  await setup();
  expect(state.navigate).not.toHaveBeenCalled();
  expect(state.start).not.toHaveBeenCalled();
  expect(state.end).not.toHaveBeenCalled();
});
it('invalidates only resource-specific history after start and resets the active session after stop', async () => {
  await setup('start');
  act(() => state.callbacks.start.onSuccess({}, { body: { forceTakeOver: false } }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', { path: { resourceId: 7 } }] });
  expect(state.success).toHaveBeenCalledWith({
    title: 'Session started',
    description: 'The session was successfully started.',
  });
  act(() => state.callbacks.end.onSuccess({}, { body: { forceTakeOver: false } }));
  expect(state.reset).toHaveBeenCalledWith({ queryKey: ['active', { path: { resourceId: 7 } }] });
  expect(state.success).toHaveBeenLastCalledWith({
    title: 'Session stopped',
    description: 'The session was successfully stopped.',
  });
  for (const [options] of state.invalidate.mock.calls) {
    if (!options.predicate) continue;
    expect(options.predicate({ queryKey: ['history', { path: { resourceId: 7 }, query: { page: 2 } }] })).toBe(true);
    expect(options.predicate({ queryKey: ['history', { path: { resourceId: 8 } }] })).toBe(false);
    expect(options.predicate({ queryKey: ['other', { path: { resourceId: 7 } }] })).toBe(false);
    expect(options.predicate({ queryKey: ['history'] })).toBe(false);
  }
});
it('reports failed start and stop requests without a success toast', async () => {
  await setup('start');
  await setup('stop');
  const error = new Error('Forbidden');
  for (const action of ['start', 'end']) act(() => state.callbacks[action].onError(error));
  expect(state.apiError).toHaveBeenCalledTimes(2);
  expect(state.apiError).toHaveBeenLastCalledWith(expect.objectContaining({ error, baseTranslationKey: 'api' }));
  expect(state.success).not.toHaveBeenCalled();
});

const startError = (status: number, body: unknown) =>
  new ApiError({ method: 'POST', url: '/start' }, { url: '/start', ok: false, status, statusText: 'x', body }, 'x');

it('asks a plugin confirmation for a QR start and shows a block reason as written', async () => {
  const { result } = await setup('start');
  const confirmation = { title: 'Reserved from 14:00', body: 'Start anyway?' };
  act(() =>
    state.callbacks.start.onError(startError(409, { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation })),
  );
  expect(result.current.confirmationDialog).not.toBeNull();
  expect(state.apiError).not.toHaveBeenCalled();
  const reason = { code: 'RESERVED', title: 'Reserved', body: 'Booked until 14:00' };
  act(() => state.callbacks.start.onError(startError(403, { code: 'START_BLOCKED', reason })));
  expect(state.error).toHaveBeenCalledWith({ title: 'Reserved', description: 'Booked until 14:00' });
  expect(state.apiError).not.toHaveBeenCalled();
});

it('sends the estimate of a machine that requires one with the QR start', async () => {
  state.estimate = 90;
  await setup('start');
  expect(state.start).toHaveBeenCalledExactlyOnceWith({
    path: { resourceId: 7 },
    body: { notes: '-- by QR-Code --', forceTakeOver: false, estimatedDurationMinutes: 90 },
  });
});
it('does not start when the estimate dialog is cancelled', async () => {
  state.estimate = null;
  await setup('start');
  expect(state.start).not.toHaveBeenCalled();
});
