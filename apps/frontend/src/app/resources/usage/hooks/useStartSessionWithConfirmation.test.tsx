import type { ReactNode } from 'react';
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { onlineManager, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError, UseResourceUsageGetActiveSessionKeyFn } from '@attraccess/react-query-client';
import { useStartSessionWithConfirmation } from './useStartSessionWithConfirmation';

const state = vi.hoisted(() => ({
  settle: { resolve: (_value: unknown) => undefined, reject: (_error: unknown) => undefined } as {
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  },
  toastError: vi.fn(),
  toastApiError: vi.fn(),
}));

vi.mock('../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ error: state.toastError, apiError: state.toastApiError }),
}));
// The real TanStack mutation, with a request the test settles by hand.
vi.mock('@attraccess/react-query-client', async (original) => {
  const { useMutation } = await import('@tanstack/react-query');
  return {
    ...(await original<typeof import('@attraccess/react-query-client')>()),
    useResourceUsageStartSession: (_mutationKey: unknown, options: object) =>
      useMutation({
        mutationFn: () =>
          new Promise((resolve, reject) => {
            state.settle = { resolve, reject };
          }),
        ...options,
      }),
  };
});

const startError = (status: number, body: unknown) =>
  new ApiError({ method: 'POST', url: '/start' }, { url: '/start', ok: false, status, statusText: 'x', body }, 'x');

const activeSession = { queryKey: UseResourceUsageGetActiveSessionKeyFn({ path: { resourceId: 3 } }) };

let client: QueryClient;
beforeEach(() => {
  vi.clearAllMocks();
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
});
afterEach(cleanup);

function setup() {
  const options = { onSuccess: vi.fn(), onError: vi.fn() };
  const view = renderHook(() => useStartSessionWithConfirmation(3, options), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    ),
  });
  return { ...view, options };
}

it('still reports success when the start control unmounts before the reply', async () => {
  const { result, unmount, options } = setup();
  act(() => void result.current.start({ notes: 'n' }));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  unmount(); // the session-started event swapped the start control out
  await act(async () => state.settle.resolve({}));
  await waitFor(() => expect(options.onSuccess).toHaveBeenCalledWith({ notes: 'n' }));
});

it('still reports a generic error after unmount, but never a plugin confirmation or block', async () => {
  const { result, unmount, options } = setup();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  act(() => void result.current.start({}));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  await act(async () =>
    state.settle.reject(
      startError(409, { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation: { title: 'T', body: 'B' } }),
    ),
  );
  await waitFor(() => expect(result.current.dialog).not.toBeNull());
  // A reload could swap out the control that shows the question.
  expect(invalidate).not.toHaveBeenCalledWith(activeSession);
  act(() => void result.current.start({}));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  await act(async () =>
    state.settle.reject(startError(403, { code: 'START_BLOCKED', reason: { code: 'R', title: 'T', body: 'B' } })),
  );
  await waitFor(() => expect(state.toastError).toHaveBeenCalledWith({ title: 'T', description: 'B' }));
  expect(options.onError).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['ResourceUsageStartBlocked'] });
  expect(invalidate).toHaveBeenCalledWith(activeSession);

  act(() => void result.current.start({}));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  unmount();
  const failure = startError(500, {});
  await act(async () => state.settle.reject(failure));
  // Started without a call-level handler: nobody else answers the error.
  await waitFor(() => expect(options.onError).toHaveBeenCalledWith(failure, {}, false));
});

it('tells whether the error handler of the start answers the error, which it cannot after unmount', async () => {
  const { result, unmount, options } = setup();
  const onCallError = vi.fn();
  const refusal = startError(400, { message: 'MissingFormSubmissionException' });
  const start = async () => {
    act(() => void result.current.start({}, onCallError));
    await waitFor(() => expect(client.isMutating()).toBe(1));
  };
  await start();
  await act(async () => state.settle.reject(refusal));
  await waitFor(() => expect(options.onError).toHaveBeenLastCalledWith(refusal, {}, true));
  expect(onCallError).toHaveBeenCalledOnce();

  await start();
  unmount();
  await act(async () => state.settle.reject(refusal));
  await waitFor(() => expect(options.onError).toHaveBeenLastCalledWith(refusal, {}, false));
  expect(onCallError).toHaveBeenCalledOnce();
});

it('shows the translated message for a network restriction and keeps it away from the caller error handlers', async () => {
  const { result, options } = setup();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  const onCallError = vi.fn();
  const restricted = startError(403, {
    statusCode: 403,
    message: 'NETWORK_RESTRICTED',
    code: 'NETWORK_RESTRICTED',
    action: 'usage.start',
  });
  act(() => void result.current.start({}, onCallError));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  await act(async () => state.settle.reject(restricted));
  await waitFor(() =>
    expect(state.toastApiError).toHaveBeenCalledWith(
      expect.objectContaining({ error: restricted, baseTranslationKey: 'api' }),
    ),
  );
  expect(options.onError).not.toHaveBeenCalled();
  expect(onCallError).not.toHaveBeenCalled();
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['GetNetworkRestrictionStatus'] });
  expect(invalidate).toHaveBeenCalledWith(activeSession);
});

it.each([
  ['a confirmation', 409, { code: 'CONFIRMATION_REQUIRED', stepId: 's', confirmation: { title: 'T', body: 'B' } }],
  ['a block', 403, { code: 'START_BLOCKED', reason: { code: 'R', title: 'T', body: 'B' } }],
  ['a network refusal', 403, { message: 'NETWORK_RESTRICTED', code: 'NETWORK_RESTRICTED' }],
  ['any other refusal', 500, {}],
])('is over once the server answered with %s, so that the control is free again', async (_case, status, body) => {
  const { result } = setup();
  const over = vi.fn();
  act(() => void result.current.start({}).then(over));
  await waitFor(() => expect(client.isMutating()).toBe(1));
  expect(over).not.toHaveBeenCalled();
  await act(async () => state.settle.reject(startError(status, body)));
  await waitFor(() => expect(over).toHaveBeenCalledOnce());
});

it('fails at once while offline instead of starting the session later on', async () => {
  onlineManager.setOnline(false);
  try {
    const { result, options } = setup();
    const settle = state.settle;
    act(() => void result.current.start({}));
    await waitFor(() => expect(state.settle).not.toBe(settle));
    await act(async () => state.settle.reject(new TypeError('Failed to fetch')));
    await waitFor(() => expect(options.onError).toHaveBeenCalledOnce());
    expect(result.current.isPending).toBe(false);
  } finally {
    onlineManager.setOnline(true);
  }
});
