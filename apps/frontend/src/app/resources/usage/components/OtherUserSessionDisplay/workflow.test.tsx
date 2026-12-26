import type { ComponentProps } from 'react';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ApiError } from '@attraccess/react-query-client';
import { OtherUserSessionDisplay } from './index';
import type { SessionNotesModal } from '../SessionNotesModal';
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
  session: {
    id: 40,
    userId: 2,
    startTime: '2026-09-01T12:00:00Z',
    user: { id: 2, username: 'Alex' },
    supervisorUser: { id: 3, username: 'Supervisor' },
  } as unknown,
  update: true,
  introducer: false,
  canControl: false,
  allowTakeover: true,
  requireEstimate: false,
  start: vi.fn(),
  end: vi.fn(),
  contact: vi.fn(),
  forms: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  apiError: vi.fn(),
  invalidate: vi.fn(),
  restricted: new Set<string>(),
  callbacks: {} as Record<
    string,
    { onSuccess: (data: { conversationId: number }) => void; onError?: (error: Error) => void }
  >,
}));
// Start readiness has its own tests; here every resource is ready unless a test says otherwise.
const readiness = vi.hoisted(() => ({ current: undefined as { ready: boolean; reasons: [] } | undefined }));
vi.mock('../../hooks/useStartReadiness', () => ({ useStartReadiness: () => readiness.current }));
vi.mock('../../../../../hooks/useNetworkRestriction', () => ({
  useNetworkRestriction: () => ({ isRestricted: (action: string) => state.restricted.has(action) }),
}));
vi.mock('../../../../../hooks/useAuth', () => ({
  // The introducer names, which show who introduces, need resources.read.
  useAuth: () => ({ user: { id: 1 }, hasPermission: (key: string) => key === 'resources.read' || state.update }),
}));
vi.mock('../../../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, error: state.error, apiError: state.apiError }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ApiError: (await original<typeof import('@attraccess/react-query-client')>()).ApiError,
  useResourceUsageGetActiveSession: () => ({ data: { usage: state.session } }),
  useResourceUsageCanControl: () => ({ data: { canControl: state.canControl } }),
  useResourceIntroducersIsIntroducer: () => ({ data: { isIntroducer: state.introducer } }),
  // Introducers and maintainers of the resource (the current user is id 1).
  useResourceIntroducersGetNames: () => ({
    data: state.introducer ? [{ userId: 1, username: 'me', role: 'introducer' }] : [],
  }),
  useGetOneResourceById: () => ({
    data: {
      type: 'machine',
      allowTakeOver: state.allowTakeover,
      requireSessionDurationEstimate: state.requireEstimate,
    },
  }),
  // The shared start hook passes onSuccess/onError at hook level and plugin handling per call.
  useResourceUsageStartSession: (_mutationKey: unknown, options: unknown) => ({
    mutate: (variables: unknown, callbacks: unknown) => {
      state.callbacks.start = state.bothCallbacks(options, callbacks, variables);
      state.start(variables);
    },
    isPending: false,
  }),
  useResourceUsageEndSession: (_mutationKey: unknown, options: (typeof state.callbacks)[string]) => {
    state.callbacks.end = state.bothCallbacks(options, undefined, { path: { resourceId: 7 }, body: {} });
    return { mutateAsync: async (sent: unknown) => state.end(sent), isPending: false };
  },
  useMessagingContactResourceHolder: (_mutationKey: unknown, options: (typeof state.callbacks)[string]) => {
    state.callbacks.contact = options;
    return { mutate: state.contact, isPending: false };
  },
  useResourceUsageStartBlockedKey: 'start-blocked',
  UseResourceUsageGetActiveSessionKeyFn: (params: unknown) => ['active', params],
  UseResourceUsageGetHistoryKeyFn: (params: unknown) => ['history', params],
  useGetNetworkRestrictionStatusKey: 'network-status',
}));
vi.mock('../../../forms/hooks/useResourceFormsSubmission', () => ({
  useResourceFormsSubmission: () => ({
    requestForms: state.forms,
    requestEndForms: () =>
      state.forms('end').then(
        (formSubmissions: unknown) => ({ formSubmissions }),
        () => null,
      ),
    modal: null,
    clearFormsDraft: vi.fn(),
  }),
}));
vi.mock('../SessionNotesModal', () => ({
  SessionModalMode: { START: 'start', END: 'end' },
  SessionNotesModal: ({ isOpen, onConfirm, onClose, mode }: ComponentProps<typeof SessionNotesModal>) =>
    isOpen ? (
      <section aria-label={`${mode} notes`}>
        <button onClick={() => onConfirm('Operator note')}>Confirm notes</button>
        <button onClick={onClose}>Cancel notes</button>
      </section>
    ) : null,
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.callbacks = {};
  state.session = {
    id: 40,
    userId: 2,
    startTime: '2026-09-01T12:00:00Z',
    user: { id: 2, username: 'Alex' },
    supervisorUser: { id: 3, username: 'Supervisor' },
  };
  state.update = true;
  state.introducer = false;
  state.canControl = false;
  state.allowTakeover = true;
  state.restricted = new Set();
  state.requireEstimate = false;
  readiness.current = undefined;
  state.forms.mockReset().mockResolvedValue([{ formId: 7, data: { ack: true } }]);
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const STOP_ALEX = "Stop Alex's session…";
const STOP_UNNAMED = 'Stop this session…';
async function stopAndConfirm() {
  fireEvent.click(screen.getByRole('button', { name: STOP_ALEX }));
  fireEvent.click(await screen.findByRole('button', { name: 'Stop session' }));
}
function mount() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<OtherUserSessionDisplay resourceId={7} />} />
        <Route path="/messages" element={<p>Conversation opened</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
it('shows the holder and supervisor and sends scoped takeover and stop submissions', async () => {
  mount();
  expect(screen.getByText('Alex')).toBeTruthy();
  expect(screen.getByText('Supervisor')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await waitFor(() =>
    expect(state.start).toHaveBeenCalledWith({
      path: { resourceId: 7 },
      body: { forceTakeOver: true, formSubmissions: [{ formId: 7, data: { ack: true } }] },
    }),
  );
  expect(state.forms).toHaveBeenCalledWith('takeover');
  // The card runs one flow at a time: the takeover is answered before the stop.
  await act(async () => state.callbacks.start.onSuccess({ conversationId: 0 }));
  await stopAndConfirm();
  await waitFor(() =>
    expect(state.end).toHaveBeenCalledWith({
      path: { resourceId: 7 },
      body: { usageId: 40, formSubmissions: [{ formId: 7, data: { ack: true } }] },
    }),
  );
  expect(state.forms).toHaveBeenCalledWith('end');
  act(() => state.callbacks.end.onSuccess({ conversationId: 0 }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', { path: { resourceId: 7 } }] });
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Takeover Successful' }));
  expect(state.success).toHaveBeenCalledWith(expect.objectContaining({ title: 'Other User Session Stopped' }));
  const historyInvalidations = state.invalidate.mock.calls.filter(([options]) => options.predicate);
  expect(historyInvalidations).toHaveLength(2);
  for (const [options] of historyInvalidations) {
    expect(options.predicate({ queryKey: ['history', { path: { resourceId: 7 }, query: { page: 2 } }] })).toBe(true);
    expect(options.predicate({ queryKey: ['history', { path: { resourceId: 8 } }] })).toBe(false);
    expect(options.predicate({ queryKey: ['other', { path: { resourceId: 7 } }] })).toBe(false);
    expect(options.predicate({ queryKey: ['history'] })).toBe(false);
  }
});
it('collects optional notes and allows cancelling without a mutation', async () => {
  mount();
  const triggers = () => document.querySelectorAll('button[aria-haspopup="true"]');
  fireEvent.click(triggers()[0]);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Takeover with Notes' }));
  fireEvent.click(screen.getByText('Cancel notes'));
  expect(state.start).not.toHaveBeenCalled();
  fireEvent.click(triggers()[0]);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Takeover with Notes' }));
  fireEvent.click(screen.getByText('Confirm notes'));
  await waitFor(() =>
    expect(state.start).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ notes: 'Operator note', forceTakeOver: true }) }),
    ),
  );
  await act(async () => state.callbacks.start.onSuccess({ conversationId: 0 }));
  expect(screen.queryByRole('region')).toBeNull();
  fireEvent.click(triggers()[1]);
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Stop other user session with Notes' }));
  fireEvent.click(screen.getByText('Confirm notes'));
  await waitFor(() =>
    expect(state.end).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.objectContaining({ notes: 'Operator note', usageId: 40 }) }),
    ),
  );
});
it('keeps cancelled forms from starting or stopping sessions and reports failed contact/takeover', async () => {
  state.forms.mockRejectedValue(new Error('user_cancelled_forms'));
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  // The card offers the next flow once this one is over.
  await waitFor(() => expect(screen.getByRole('button', { name: STOP_ALEX })).toBeEnabled());
  await stopAndConfirm();
  await waitFor(() => expect(state.forms).toHaveBeenCalledTimes(2));
  expect(state.start).not.toHaveBeenCalled();
  expect(state.end).not.toHaveBeenCalled();
  state.forms.mockResolvedValue([]);
  await waitFor(() => expect(screen.getByRole('button', { name: 'Takeover Resource' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await waitFor(() => expect(state.start).toHaveBeenCalledOnce());
  act(() => state.callbacks.start.onError?.(new Error('Forbidden')));
  act(() => state.callbacks.contact.onError?.(new Error('Unavailable')));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'Takeover Failed' }));
  expect(state.error).toHaveBeenCalledWith(expect.objectContaining({ title: 'Could not contact user' }));
  // A failed takeover reloads the shown session.
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['active', { path: { resourceId: 7 } }] });
  fireEvent.click(screen.getByRole('button', { name: 'Contact current user' }));
  expect(state.contact).toHaveBeenCalledWith({ path: { resourceId: 7 }, query: { userId: 2 } });
  act(() => state.callbacks.contact.onSuccess({ conversationId: 10 }));
  expect(screen.getByText('Conversation opened')).toBeTruthy();
});
it('enforces distinct takeover and stop permissions and hides own or absent sessions', () => {
  state.update = false;
  state.canControl = true;
  let view = mount();
  expect(screen.getByRole('button', { name: 'Takeover Resource' })).toBeTruthy();
  expect(screen.queryByRole('button', { name: STOP_ALEX })).toBeNull();
  view.unmount();
  state.allowTakeover = false;
  state.introducer = true;
  view = mount();
  expect(screen.queryByRole('button', { name: 'Takeover Resource' })).toBeNull();
  expect(screen.getByRole('button', { name: STOP_ALEX })).toBeTruthy();
  view.unmount();
  state.session = { userId: 1 };
  view = mount();
  expect(screen.queryByText('In use')).toBeNull();
  view.unmount();
  state.session = undefined;
  mount();
  expect(screen.queryByText('In use')).toBeNull();
});
it('lets maintainers and the supervisor stop the session, like the server does', () => {
  state.update = false;
  state.allowTakeover = false;
  state.introducer = true;
  let view = mount();
  expect(screen.getByRole('button', { name: STOP_ALEX })).toBeTruthy();
  view.unmount();
  state.introducer = false;
  state.session = { id: 41, userId: 2, startTime: '2026-09-01T12:00:00Z', supervisorUserId: 1 };
  view = mount();
  expect(screen.getByRole('button', { name: STOP_UNNAMED })).toBeTruthy();
  view.unmount();
  state.session = { id: 42, userId: 2, startTime: '2026-09-01T12:00:00Z', supervisorUserId: 3 };
  mount();
  expect(screen.queryByRole('button', { name: STOP_UNNAMED })).toBeNull();
});
it('shows a redacted session as in use without a holder to contact', () => {
  state.update = false;
  state.session = { startTime: '2026-09-01T12:00:00Z' };
  mount();
  expect(screen.getByText('In use')).toBeTruthy();
  expect(screen.getByText('Unknown User')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Contact current user' })).toBeNull();
});

const startError = (status: number, body: unknown) =>
  new ApiError({ method: 'POST', url: '/start' }, { url: '/start', ok: false, status, statusText: 'x', body }, 'x');

it('asks a plugin confirmation on takeover and retries with the step id', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await waitFor(() => expect(state.start).toHaveBeenCalledOnce());
  const confirmation = { title: 'Reserved from 14:00', body: 'Take over anyway?', confirmLabel: 'Take over' };
  act(() =>
    state.callbacks.start.onError?.(startError(409, { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation })),
  );
  expect(state.error).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByRole('button', { name: 'Take over' }));
  expect(state.start).toHaveBeenLastCalledWith({
    path: { resourceId: 7 },
    body: expect.objectContaining({ forceTakeOver: true, confirmedStepIds: ['s1'] }),
  });
});

it('shows the plugin reason when a takeover is blocked', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await waitFor(() => expect(state.start).toHaveBeenCalledOnce());
  const reason = { code: 'RESERVED', title: 'Reserved', body: 'Booked until 14:00' };
  act(() => state.callbacks.start.onError?.(startError(403, { code: 'START_BLOCKED', reason })));
  expect(state.error).toHaveBeenCalledExactlyOnceWith({ title: 'Reserved', description: 'Booked until 14:00' });
});

it('closes the takeover notes modal when the plugin confirmation or block notice appears', async () => {
  mount();
  const openNotes = async (starts: number) => {
    fireEvent.click(document.querySelectorAll('button[aria-haspopup="true"]')[0]);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Takeover with Notes' }));
    fireEvent.click(screen.getByText('Confirm notes'));
    await waitFor(() => expect(state.start).toHaveBeenCalledTimes(starts));
  };
  await openNotes(1);
  const reason = { code: 'RESERVED', title: 'Reserved', body: 'Booked until 14:00' };
  await act(async () => state.callbacks.start.onError?.(startError(403, { code: 'START_BLOCKED', reason })));
  expect(screen.queryByText('Confirm notes')).toBeNull();
  await openNotes(2);
  const confirmation = { title: 'Reserved from 14:00', body: 'Take over anyway?' };
  act(() =>
    state.callbacks.start.onError?.(startError(409, { code: 'CONFIRMATION_REQUIRED', stepId: 's1', confirmation })),
  );
  expect(screen.queryByText('Confirm notes')).toBeNull();
});
it('keeps takeover and stop visible but disabled outside the allowed network, and says why', () => {
  state.restricted = new Set(['usage.takeover', 'usage.end']);
  mount();
  expect(screen.getByRole('button', { name: 'Takeover Resource' }).hasAttribute('disabled')).toBe(true);
  expect(screen.getByRole('button', { name: STOP_ALEX }).hasAttribute('disabled')).toBe(true);
  const notes = screen.getAllByRole('note');
  expect(notes).toHaveLength(2);
  expect(notes[0].textContent).toBe('Only available from the local network.');
});
it('shows the translated refusal when stopping fails outside the network, and asks for the status again', async () => {
  mount();
  await stopAndConfirm();
  await waitFor(() => expect(state.end).toHaveBeenCalled());
  const refusal = { status: 403, body: { message: 'NETWORK_RESTRICTED', code: 'NETWORK_RESTRICTED' } };
  act(() => state.callbacks.end.onError?.(refusal as unknown as Error));
  expect(state.apiError).toHaveBeenCalledWith(expect.objectContaining({ error: refusal, baseTranslationKey: 'api' }));
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['network-status'] });
  expect(state.success).not.toHaveBeenCalled();
});

it('asks the new holder for a duration estimate on takeover and sends it', async () => {
  state.requireEstimate = true;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await screen.findByText('How long will you use this machine?');
  expect(state.forms).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: '4h 0m' }));
  fireEvent.click(screen.getByRole('button', { name: 'Start' }));
  await waitFor(() =>
    expect(state.start).toHaveBeenCalledWith({
      path: { resourceId: 7 },
      body: {
        forceTakeOver: true,
        formSubmissions: [{ formId: 7, data: { ack: true } }],
        estimatedDurationMinutes: 240,
      },
    }),
  );
});

it('aborts the takeover when the duration estimate is cancelled', async () => {
  state.requireEstimate = true;
  mount();
  fireEvent.click(screen.getByRole('button', { name: 'Takeover Resource' }));
  await screen.findByText('How long will you use this machine?');
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByText('How long will you use this machine?')).toBeNull());
  expect(state.forms).not.toHaveBeenCalled();
  expect(state.start).not.toHaveBeenCalled();
});

it('names the holder on the force-end and asks before it stops their session', async () => {
  mount();
  fireEvent.click(screen.getByRole('button', { name: STOP_ALEX }));
  expect(await screen.findByRole('alertdialog', { name: "Stop Alex's session?" })).toBeTruthy();
  expect(screen.getByText('The session ends right away. This cannot be undone.')).toBeTruthy();
  expect(state.forms).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  expect(state.end).not.toHaveBeenCalled();
  await stopAndConfirm();
  await waitFor(() => expect(state.end).toHaveBeenCalledOnce());
  expect(state.end).toHaveBeenCalledWith(expect.objectContaining({ body: expect.objectContaining({ usageId: 40 }) }));
});

it('disables the takeover while the resource cannot start sessions, but keeps the force-end', () => {
  readiness.current = { ready: false, reasons: [] };
  mount();
  expect(screen.getByRole('button', { name: 'Takeover Resource' }).hasAttribute('disabled')).toBe(true);
  const [takeoverMenu, stopMenu] = document.querySelectorAll('button[aria-haspopup="true"]');
  expect(takeoverMenu.hasAttribute('disabled')).toBe(true);
  // Ending a session is not a start, so a resource that cannot start still lets it end.
  expect(screen.getByRole('button', { name: STOP_ALEX }).hasAttribute('disabled')).toBe(false);
  expect(stopMenu.hasAttribute('disabled')).toBe(false);
});
