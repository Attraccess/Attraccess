import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { EndUsageSessionDto } from '@attraccess/react-query-client';
import { useEndSession } from './useEndSession';

type Variables = { path: { resourceId: number }; body: EndUsageSessionDto };
type Callbacks<V> = {
  onSuccess?: (data: unknown, v: V) => void;
  onError?: (error: unknown, v: V) => void;
  onSettled?: () => void;
  networkMode?: string;
};

const state = vi.hoisted(() => ({
  end: vi.fn(),
  networkModes: {} as Record<string, string | undefined>,
  invalidate: vi.fn(),
  contact: vi.fn(),
  toast: { success: vi.fn(), warning: vi.fn(), apiError: vi.fn(), error: vi.fn() },
  onEnded: vi.fn(),
  onSuccess: vi.fn(),
  onError: undefined as undefined | (() => void),
}));

vi.mock('@attraccess/react-query-client', async () => {
  const { useState } = await import('react');
  /** Behaves like the mutation of react-query, as far as the hook uses it. */
  const useMutation = <V,>(call: (variables: V) => Promise<unknown>, options: Callbacks<V>) => {
    const [status, setStatus] = useState<{ isPending: boolean; error: unknown }>({ isPending: false, error: null });
    const mutateAsync = async (variables: V) => {
      setStatus({ isPending: true, error: null });
      try {
        const data = await call(variables);
        options.onSuccess?.(data, variables);
        setStatus({ isPending: false, error: null });
        return data;
      } catch (error) {
        options.onError?.(error, variables);
        setStatus({ isPending: false, error });
        throw error;
      } finally {
        options.onSettled?.();
      }
    };
    return {
      ...status,
      isError: status.error !== null,
      mutateAsync,
      mutate: (variables: V) => void mutateAsync(variables).catch(() => undefined),
    };
  };
  return {
    useResourceUsageEndSession: (_key: unknown, options: Callbacks<Variables>) => {
      state.networkModes.end = options.networkMode;
      return useMutation(state.end, options);
    },
    useMessagingRequestSessionEndHelp: (_key: unknown, options: Callbacks<unknown>) => {
      state.networkModes.contact = options.networkMode;
      return useMutation(state.contact, options);
    },
    useGetNetworkRestrictionStatusKey: 'network-status',
    useFindMaintenancesKey: 'maintenances',
    useListMaintenanceRequestsKey: 'maintenance-requests',
    UseResourceUsageGetActiveSessionKeyFn: ({ path }: Variables) => ['active', path.resourceId],
  };
});
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => state.toast }));

const deviceFailure = (overrides: object = {}) => ({
  status: 503,
  body: {
    code: 'DEVICE_ACTION_FAILED',
    message: 'technical text',
    failureKind: 'transport-dispatch',
    deviceName: 'Saw plug',
    reason: { code: 'device_unreachable', en: 'The device does not answer', de: 'Das Gerät antwortet nicht' },
    usageId: 40,
    canForceEnd: false,
    ...overrides,
  },
});
const BODY = {
  usageId: 40,
  notes: 'done',
  formSubmissions: [{ formId: 7, answers: [] }],
  maintenanceRequest: { reason: 'Blade is dull' },
};

function Harness({ resourceName }: { resourceName?: string }) {
  const { end, dialog } = useEndSession({
    onEnded: state.onEnded,
    onSuccess: state.onSuccess,
    onError: state.onError,
  });
  return (
    <>
      <button onClick={() => end({ resourceId: 7, resourceName, body: BODY })}>End</button>
      <button onClick={() => end({ resourceId: 8, body: { usageId: 50 } })}>End other</button>
      {dialog}
    </>
  );
}
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
async function failOnce(overrides?: object) {
  state.end.mockRejectedValueOnce(deviceFailure(overrides));
  render(<Harness />);
  press('End');
  await screen.findByRole('dialog', { name: 'Session not ended' });
}

beforeEach(() => {
  vi.resetAllMocks();
  state.onError = undefined;
});
afterEach(cleanup);

it('says why the session keeps running and tries again with the same answers', async () => {
  await failOnce();
  expect(screen.getByText(/The device “Saw plug” did not answer, so the session is still running\./)).toHaveTextContent(
    'Reason: The device does not answer',
  );
  expect(screen.queryByText(/technical text/)).toBeNull();
  expect(state.onEnded).not.toHaveBeenCalled();
  expect(state.toast.apiError).not.toHaveBeenCalled();

  state.end.mockResolvedValueOnce({ id: 40 });
  press('Retry');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.end).toHaveBeenCalledTimes(2);
  expect(state.end).toHaveBeenLastCalledWith({ path: { resourceId: 7 }, body: BODY });
  expect(state.onEnded).toHaveBeenCalledOnce();
  expect(state.onSuccess).toHaveBeenCalledOnce();
  expect(state.toast.warning).not.toHaveBeenCalled();
});

it('stays open and says so when another try fails', async () => {
  await failOnce();
  state.end.mockRejectedValueOnce(deviceFailure());
  press('Retry');
  expect(await screen.findByText('It did not work this time either.')).toBeInTheDocument();
});

it('takes a double click for one try and one message', async () => {
  await failOnce();
  const doubleClick = (name: string) => {
    const button = screen.getByRole('button', { name });
    // In one go, so that nothing renders between the two clicks.
    act(() => {
      button.click();
      button.click();
    });
  };
  state.end.mockRejectedValue(deviceFailure());
  doubleClick('Retry');
  await screen.findByText('It did not work this time either.');
  expect(state.end).toHaveBeenCalledTimes(2);
  // The next try still goes through.
  press('Retry');
  await waitFor(() => expect(state.end).toHaveBeenCalledTimes(3));

  state.contact.mockRejectedValueOnce({ status: 429 });
  doubleClick('Contact manager');
  await screen.findByText(/too quickly/);
  expect(state.contact).toHaveBeenCalledOnce();
  state.contact.mockResolvedValueOnce({});
  doubleClick('Contact manager');
  await screen.findByRole('button', { name: 'Message sent' });
  expect(state.contact).toHaveBeenCalledTimes(2);
});

it.each([
  ['maintenance-started', /The machine is now in maintenance/],
  ['maintenance-active', /already in maintenance/],
  ['maintenance-requested', /A maintenance request was filed/],
  ['maintenance-request-failed', /could not be filed/],
  ['forced', /check that the machine is switched off/],
])('warns instead of reporting a plain success when the session ended with "%s"', async (endedDespite, text) => {
  await failOnce();
  state.end.mockResolvedValueOnce({ id: 40, endedDespite });
  press('Retry');
  await waitFor(() => expect(state.onEnded).toHaveBeenCalledOnce());
  expect(state.toast.warning).toHaveBeenCalledWith(
    expect.objectContaining({
      title: 'Session ended, machine may still be on',
      description: expect.stringMatching(text),
    }),
  );
  expect(state.onSuccess).not.toHaveBeenCalled();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['maintenances'] });
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['maintenance-requests'] });
});

it('offers the forced end only to those who may use it, and asks first', async () => {
  await failOnce();
  expect(screen.queryByRole('button', { name: 'Force end' })).toBeNull();
  cleanup();

  await failOnce({ canForceEnd: true });
  press('Force end');
  const confirmation = await screen.findByRole('alertdialog', { name: 'End the session anyway?' });
  expect(confirmation).toHaveTextContent('The machine may still be on.');
  expect(state.end).toHaveBeenCalledTimes(2);
  state.end.mockResolvedValueOnce({ id: 40, endedDespite: 'forced' });
  fireEvent.click(document.querySelector('[data-cy="force-end-session-confirm"]') as HTMLElement);
  await waitFor(() =>
    expect(state.end).toHaveBeenLastCalledWith({ path: { resourceId: 7 }, body: { ...BODY, force: true } }),
  );
});

it('sends the message to the managers once, also after closing the dialog and trying again', async () => {
  await failOnce();
  state.contact.mockResolvedValueOnce({ conversationId: 3 });
  press('Contact manager');
  const sent = await screen.findByRole('button', { name: 'Message sent' });
  expect(sent).toBeDisabled();
  expect(state.contact).toHaveBeenCalledExactlyOnceWith({ path: { resourceId: 7 }, body: { usageId: 40 } });

  press('Close');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  state.end.mockRejectedValueOnce(deviceFailure());
  press('End');
  expect(await screen.findByRole('button', { name: 'Message sent' })).toBeDisabled();
});

it.each([
  [{ status: 429, body: {} }, /too quickly/],
  [{ status: 404, body: { code: 'NO_MACHINE_MANAGER' } }, /nobody to contact/],
  [{ status: 500, body: {} }, /could not be sent/],
])('says in plain words why the message was not sent (%o)', async (error, text) => {
  await failOnce();
  state.contact.mockRejectedValueOnce(error);
  press('Contact manager');
  expect(await screen.findByText(text)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Contact manager' })).toBeEnabled();
});

it('closes the dialog and shows any other refusal as before', async () => {
  await failOnce();
  const refusal = { status: 403, body: { code: 'NETWORK_RESTRICTED' } };
  state.end.mockRejectedValueOnce(refusal);
  press('Retry');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.toast.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal }));
});

it('tells the caller whether a refusal came from the dialog', async () => {
  state.onError = vi.fn();
  const refusal = { status: 400, body: {} };
  state.end.mockRejectedValueOnce(refusal);
  render(<Harness />);
  await act(async () => press('End'));
  expect(state.onError).toHaveBeenCalledWith(refusal, false);
  state.end.mockRejectedValueOnce(deviceFailure()).mockRejectedValueOnce(refusal);
  press('End');
  await screen.findByRole('dialog', { name: 'Session not ended' });
  press('Retry');
  await waitFor(() => expect(state.onError).toHaveBeenLastCalledWith(refusal, true));
  expect(state.toast.apiError).not.toHaveBeenCalled();
});

it('keeps the dialog and its answers when the server cannot be reached', async () => {
  await failOnce();
  state.end.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  press('Retry');

  await waitFor(() =>
    expect(state.toast.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'No answer from the server' })),
  );
  expect(screen.getByRole('dialog', { name: 'Session not ended' })).toBeInTheDocument();
  expect(state.toast.apiError).not.toHaveBeenCalled();

  state.end.mockResolvedValueOnce({ id: 40 });
  press('Retry');
  await waitFor(() => expect(state.onEnded).toHaveBeenCalledTimes(1));
  expect(state.end).toHaveBeenLastCalledWith({ path: { resourceId: 7 }, body: BODY });
});

it('fails at once without a connection instead of ending the session later', async () => {
  await failOnce();
  expect(state.networkModes).toEqual({ end: 'always', contact: 'always' });
});

it.each([
  [undefined, 'Session not ended'],
  ['Saw', 'Session on Saw not ended'],
])('says in a toast that the session still runs after the user left the page (machine: %s)', async (name, title) => {
  let fail = (_error: unknown) => undefined as void;
  state.end.mockReturnValueOnce(new Promise((_resolve, reject) => (fail = reject)));
  const { unmount } = render(<Harness resourceName={name} />);
  press('End');
  unmount();
  await act(async () => fail(deviceFailure()));
  expect(state.toast.error).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      title,
      description:
        'The device “Saw plug” did not answer, so the session is still running. Reason: The device does not answer.',
    }),
  );
});

it('shows no toast next to the dialog', async () => {
  await failOnce();
  expect(state.toast.error).not.toHaveBeenCalled();
});

const ACTIVE_SESSION = { queryKey: ['active', 7] };

it.each([409, 503])('keeps the dialog when the server refuses another try for now (%s)', async (status) => {
  await failOnce();
  const refusal = { status, body: { message: 'Busy' } };
  state.end.mockRejectedValueOnce(refusal);
  press('Retry');
  await waitFor(() =>
    expect(state.toast.apiError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ error: refusal })),
  );
  expect(screen.getByRole('dialog', { name: 'Session not ended' })).toBeInTheDocument();
  expect(state.invalidate).not.toHaveBeenCalledWith(ACTIVE_SESSION);
});

it.each([400, 403, 404])('closes the dialog and reloads the session after any other refusal (%s)', async (status) => {
  await failOnce();
  state.end.mockRejectedValueOnce({ status, body: { message: 'No active session found' } });
  press('Retry');
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(state.toast.apiError).toHaveBeenCalledOnce();
  expect(state.invalidate).toHaveBeenCalledWith(ACTIVE_SESSION);
});

it('locks the dialog during its own try only, not while another session ends', async () => {
  await failOnce();
  state.end.mockReturnValue(new Promise(() => undefined));
  // The open dialog hides the page behind it.
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'End other', hidden: true })));
  expect(state.end).toHaveBeenCalledTimes(2);
  expect(screen.getByRole('button', { name: 'Close' })).toBeEnabled();

  press('Retry');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Close' })).toBeDisabled());
  expect(state.end).toHaveBeenCalledTimes(3);
});
