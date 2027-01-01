import type { ComponentProps } from 'react';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { ApiError, AuthenticationType } from '@attraccess/react-query-client';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AcceptInvitation } from './accept-invitation';
import { CreateAdminStep } from './first-time-setup/steps/CreateAdminStep';
import type { PasswordField } from '../components/PasswordField';
const state = vi.hoisted(() => ({
  accept: vi.fn(),
  create: vi.fn(),
  login: vi.fn(),
  success: vi.fn(),
  apiError: vi.fn(),
  invalidate: vi.fn(),
  refetch: vi.fn(),
  status: { stepsCompleted: { admin: false } } as { stepsCompleted: { admin: boolean } },
  createError: null as Error | null,
  /** When the last status arrived. */
  statusAt: (): number => 0,
  callbacks: {} as Record<string, { onSuccess: (user: { username: string }) => void; onError: (error: Error) => void }>,
}));
vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({ isAuthenticated: false }),
  useLogin: () => ({ mutate: state.login }),
}));
// The link check has its own tests with the page; here the link works.
vi.mock('./unauthorized/link-page/useLinkCheck', () => ({
  useLinkCheck: () => ({ data: { username: 'alex', email: 'alex@example.test' }, error: null }),
}));
vi.mock('../components/toastProvider', () => ({
  useToastMessage: () => ({ success: state.success, apiError: state.apiError }),
}));
vi.mock('@tanstack/react-query', async (original) => ({
  ...(await original<typeof import('@tanstack/react-query')>()),
  useQueryClient: () => ({
    invalidateQueries: async (filter: unknown) => state.invalidate(filter),
    cancelQueries: async () => undefined,
    refetchQueries: state.refetch,
    setQueryData: (_key: unknown, update: (status: typeof state.status) => typeof state.status) => {
      state.status = update(state.status);
    },
    getQueryData: () => state.status,
    getQueryState: () => ({ data: state.status, dataUpdatedAt: state.statusAt() }),
  }),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useAcceptInvitation: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.accept = callbacks;
    return { mutate: state.accept, isPending: false };
  },
  useCreateOneUser: (_mutationKey: unknown, callbacks: (typeof state.callbacks)[string]) => {
    state.callbacks.create = callbacks;
    return { mutate: state.create, isPending: false, error: state.createError };
  },
  useGetPublicPasswordPolicy: () => ({ data: undefined }),
  UseFindManyKeyFn: () => ['users'],
  UseGetFirstTimeSetupStatusKeyFn: () => ['setup'],
}));
vi.mock('../components/PasswordField', async (original) => ({
  ...(await original<typeof import('../components/PasswordField')>()),
  PasswordField: ({
    value,
    onValueChange,
    confirmationValue,
    onConfirmationChange,
    passwordLabel,
    confirmationLabel,
    serverErrors,
  }: ComponentProps<typeof PasswordField>) => (
    <div>
      <label>
        {passwordLabel}
        <input required value={value} onChange={(event) => onValueChange(event.target.value)} />
      </label>
      <label>
        {confirmationLabel}
        <input required value={confirmationValue} onChange={(event) => onConfirmationChange?.(event.target.value)} />
      </label>
      <output>{JSON.stringify(serverErrors)}</output>
    </div>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.callbacks = {};
  state.refetch.mockReset();
  state.status = { stepsCompleted: { admin: false } };
  state.createError = null;
  state.statusAt = () => 0;
});
afterEach(cleanup);
function policyError() {
  return new ApiError(
    { method: 'POST', url: '/users' },
    {
      url: '/users',
      ok: false,
      status: 400,
      statusText: 'Bad Request',
      body: { policyErrors: [{ code: 'minLength', message: 'Too short' }] },
    },
    'Policy rejected',
  );
}
function invitation(path = '/accept?token=invitation-token&email=alex%40example.test') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/accept" element={<AcceptInvitation />} />
        <Route path="/" element={<p>Home</p>} />
      </Routes>
    </MemoryRouter>,
  );
}
it('validates invitation passwords, submits its token and logs in after acceptance', () => {
  invitation();
  fireEvent.change(screen.getByLabelText('Choose a password'), { target: { value: 'secure-password' } });
  fireEvent.change(screen.getByLabelText('Confirm your password'), { target: { value: 'mismatch' } });
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  expect(state.accept).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Confirm your password'), { target: { value: 'secure-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Accept invitation' }));
  expect(state.accept).toHaveBeenCalledWith({
    body: { token: 'invitation-token', email: 'alex@example.test', password: 'secure-password' },
  });
  act(() => state.callbacks.accept.onSuccess({ username: 'alex' }));
  expect(state.login).toHaveBeenCalledWith({ username: 'alex', password: 'secure-password', tokenLocation: 'cookie' });
  expect(screen.getByText('Home')).toBeTruthy();
  expect(state.success).toHaveBeenCalledWith({ title: 'Invitation accepted', description: 'Welcome to Attraccess!' });
});
it('shows invitation policy errors at the field and other failures beside the form', () => {
  invitation();
  act(() => state.callbacks.accept.onError(policyError()));
  expect(screen.getByRole('status')).toHaveTextContent('minLength');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByLabelText('Choose a password'), { target: { value: 'longer-password' } });
  expect(screen.getByRole('status')).toHaveTextContent('[]');
  act(() => state.callbacks.accept.onError(new Error('Unavailable')));
  expect(screen.getByRole('alert')).toHaveTextContent('server could not be reached');
  expect(state.apiError).not.toHaveBeenCalled();
});
const STRONG_PASSWORD = 'violet-harbor-sings-92';
function fillAdmin(password = STRONG_PASSWORD) {
  fireEvent.change(screen.getByRole('textbox', { name: /Username/ }), { target: { value: 'admin-user' } });
  fireEvent.change(screen.getByRole('textbox', { name: /Email address/ }), { target: { value: 'admin@example.test' } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: password } });
}
const createButton = () => screen.getByRole('button', { name: 'Create admin account' });
const apiError = (status: number, message: string) =>
  new ApiError(
    { method: 'POST', url: '/users' },
    { url: '/users', ok: false, status, statusText: '', body: { message, statusCode: status } },
    message,
  );
it('creates the first administrator in the language the page is shown in', async () => {
  render(<CreateAdminStep isOverwrite={false} onSuccess={vi.fn()} />);
  fillAdmin();
  const button = createButton();
  act(() => useTranslationState.setState({ language: 'de' }));
  fireEvent.click(button);
  await waitFor(() => expect(state.create).toHaveBeenCalledWith({ body: expect.objectContaining({ locale: 'de' }) }));
  act(() => useTranslationState.setState({ language: 'en' }));
});
it.each([false, true])(
  'creates the first administrator and refreshes setup state (overwrite=%s)',
  async (isOverwrite) => {
    // The next step opens unlocked only when the status already knows the administrator.
    const success = vi.fn(() => expect(state.status.stepsCompleted.admin).toBe(true));
    render(<CreateAdminStep isOverwrite={isOverwrite} onSuccess={success} />);
    expect(createButton()).toBeDisabled();
    fillAdmin();
    fireEvent.click(createButton());
    await waitFor(() =>
      expect(state.create).toHaveBeenCalledWith({
        body: {
          username: 'admin-user',
          email: 'admin@example.test',
          password: STRONG_PASSWORD,
          strategy: AuthenticationType.LOCAL_PASSWORD,
          locale: 'en',
          ...(isOverwrite ? { overwriteFirstTimeAdmin: true } : {}),
        },
      }),
    );
    await act(async () => state.callbacks.create.onSuccess({ username: 'admin-user' }));
    expect(success).toHaveReturnedTimes(1);
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['users'] });
    expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['setup'] });
  },
);
it('creates no second account when an administrator was created elsewhere in the meantime', async () => {
  const closed = vi.fn();
  state.refetch.mockImplementation(async () => {
    state.status = { stepsCompleted: { admin: true } };
  });
  render(<CreateAdminStep onSetupClosed={closed} />);
  fillAdmin();
  fireEvent.click(createButton());
  await waitFor(() => expect(closed).toHaveBeenCalledOnce());
  expect(state.create).not.toHaveBeenCalled();
});
it('goes to the last step instead of replacing an administrator that appears while the form is open', () => {
  const closed = vi.fn();
  const view = render(<CreateAdminStep onSetupClosed={closed} />);
  fillAdmin();
  view.rerender(<CreateAdminStep onSetupClosed={closed} isOverwrite />);
  expect(closed).toHaveBeenCalledOnce();
  expect(state.create).not.toHaveBeenCalled();
});
it.each([
  ['that can be its own because the answer was lost', new Error('Failed to fetch'), false, 0],
  ['after its own was refused', apiError(400, 'Invalid'), false, 1],
  ['after the status said that its own was taken back', apiError(503, 'EmailSendFailed'), true, 1],
])('treats an administrator %s accordingly', async (_case, failure, isStatusNew, closedCalls) => {
  if (isStatusNew) state.statusAt = () => Infinity;
  const closed = vi.fn();
  const view = render(<CreateAdminStep onSetupClosed={closed} />);
  fillAdmin();
  fireEvent.click(createButton());
  await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
  await act(async () => state.callbacks.create.onError(failure));
  view.rerender(<CreateAdminStep onSetupClosed={closed} isOverwrite />);
  expect(closed).toHaveBeenCalledTimes(closedCalls);
});
it('corrects its own administrator when the answer was lost, also before the page knows it', async () => {
  const closed = vi.fn();
  render(<CreateAdminStep onSetupClosed={closed} />);
  fillAdmin();
  fireEvent.click(createButton());
  await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
  await act(async () => state.callbacks.create.onError(new Error('Failed to fetch')));
  state.refetch.mockImplementation(async () => {
    state.status = { stepsCompleted: { admin: true } };
  });
  fireEvent.click(createButton());
  await waitFor(() => expect(state.create).toHaveBeenCalledTimes(2));
  expect(state.create.mock.calls[1][0].body.overwriteFirstTimeAdmin).toBe(true);
  expect(closed).not.toHaveBeenCalled();
});
it('creates the administrator also when the status gets no answer', async () => {
  vi.useFakeTimers();
  try {
    state.refetch.mockReturnValue(new Promise(() => undefined));
    render(<CreateAdminStep />);
    fillAdmin();
    fireEvent.click(createButton());
    await act(() => vi.advanceTimersByTimeAsync(3_500));
    expect(state.create).toHaveBeenCalledOnce();
  } finally {
    vi.useRealTimers();
  }
});
it.each(['short', 'admin-user-admin-user'])(
  'does not offer to create an administrator with the password "%s"',
  (password) => {
    render(<CreateAdminStep />);
    fillAdmin(password);
    expect(createButton()).toBeDisabled();
    fillAdmin();
    expect(createButton()).toBeEnabled();
  },
);
it('explains an invalid email address of the administrator at the field', async () => {
  render(<CreateAdminStep />);
  fillAdmin();
  fireEvent.change(screen.getByRole('textbox', { name: /Email address/ }), { target: { value: 'not-an-email' } });
  fireEvent.click(createButton());
  expect(await screen.findByText(/Enter a valid email address/)).toBeInTheDocument();
  expect(state.create).not.toHaveBeenCalled();
});
it('presents first-admin policy errors at the field and others on the page', () => {
  const closed = vi.fn();
  const view = render(<CreateAdminStep onSetupClosed={closed} />);
  state.createError = policyError();
  act(() => state.callbacks.create.onError(policyError()));
  expect(screen.getByRole('status')).toHaveTextContent('minLength');
  expect(screen.queryByRole('alert')).toBeNull();
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'new-password' } });
  expect(screen.getByRole('status')).toHaveTextContent('[]');

  state.createError = apiError(409, 'Username taken');
  state.invalidate.mockClear();
  act(() => state.callbacks.create.onError(apiError(409, 'Username taken')));
  view.rerender(<CreateAdminStep onSetupClosed={closed} />);
  // The account may exist after all: its answer was lost.
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['setup'] });
  expect(screen.getByRole('alert')).toBeTruthy();
  expect(state.apiError).not.toHaveBeenCalled();
  expect(closed).not.toHaveBeenCalled();

  act(() => state.callbacks.create.onError(apiError(403, 'First-time setup is already complete')));
  expect(closed).toHaveBeenCalledOnce();
});
