import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Providers } from '@attraccess/ui';
import { ConfirmDeleteAccount } from './index';
import en from './en.json';
import de from './de.json';
const state = vi.hoisted(() => ({
  query: new URLSearchParams(),
  mutate: vi.fn(),
  invalidate: vi.fn(),
  reset: vi.fn(),
  currentUser: undefined as { status: string; fetchStatus: string } | undefined,
  pending: false,
  existing: [] as string[],
  signedIn: false,
  options: {} as {
    onSuccess: (result: { alreadyDeleted: boolean }) => void;
    onError: (error: Error) => void;
    onSettled: () => void;
  },
}));
const t = (key: string, vars?: { email?: string; wait?: string }) =>
  [key, vars?.email ?? (key.includes('TooManyAuthAttempts') ? vars?.wait : undefined)]
    .filter((part) => part !== undefined)
    .join(':');
vi.mock('@attraccess/plugins-frontend-ui', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@attraccess/plugins-frontend-ui')>()),
  useTranslations: () => ({
    t,
    language: 'en',
    tMessage: (message: { key: string; data?: Parameters<typeof t>[1] }) => t(message.key, message.data),
    tExists: (key: string, options?: { succeedIfKeyIsObject?: boolean }) =>
      state.existing.includes(key) ||
      (!!options?.succeedIfKeyIsObject && state.existing.some((existing) => existing.startsWith(`${key}.`))),
  }),
  useUrlQuery: () => state.query,
}));
vi.mock('../../hooks/useAuth', () => ({ useAuth: () => ({ isAuthenticated: state.signedIn }) }));
vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({
    invalidateQueries: state.invalidate,
    resetQueries: state.reset,
    // Exact-key lookup, like TanStack's: the key the current-user hook caches under.
    getQueryState: (key: unknown) =>
      JSON.stringify(key) === JSON.stringify(['current-user', {}]) ? state.currentUser : undefined,
  }),
}));
vi.mock('@attraccess/react-query-client', () => ({
  useGetCurrentKey: 'current-user',
  UseGetCurrentKeyFn: (clientOptions = {}) => ['current-user', clientOptions],
  useConfirmDeleteAccount: (_mutationKey: unknown, options: typeof state.options) => {
    state.options = options;
    return { mutate: state.mutate, isPending: state.pending };
  },
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.query = new URLSearchParams('token=one-use-token&email=user%40example.com');
  state.pending = false;
  state.existing = [];
  state.signedIn = false;
  state.currentUser = { status: 'error', fetchStatus: 'idle' };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
function Location() {
  return <output data-testid="location">{useLocation().pathname}</output>;
}
function mount() {
  return render(
    <Providers>
      <MemoryRouter initialEntries={['/confirm-delete-account']}>
        <ConfirmDeleteAccount />
        <Location />
      </MemoryRouter>
    </Providers>,
  );
}
const apiError = (message: string) => Object.assign(new Error(message), { body: { message } });
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const expectStartPage = () => expect(screen.getByTestId('location').textContent).toBe('/');
const keys = (value: object, prefix = ''): string[] =>
  Object.entries(value).flatMap(([key, child]) =>
    typeof child === 'object' ? keys(child, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

it('never calls the mutation on mount, rerender or after timers', () => {
  vi.useFakeTimers();
  const view = mount();
  view.rerender(
    <MemoryRouter>
      <ConfirmDeleteAccount />
    </MemoryRouter>,
  );
  act(() => {
    vi.advanceTimersByTime(10000);
  });
  expect(state.mutate).not.toHaveBeenCalled();
  expect(screen.getByText('confirm.title')).toBeTruthy();
  expect(screen.getByText('confirm.description:user@example.com')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'confirm.action' }).className).toContain('button--danger');
  expect(screen.getByRole('button', { name: 'confirm.cancel' })).toBeTruthy();
});

it('cancels to the start page without an API call, also with Escape', () => {
  mount();
  press('confirm.cancel');
  expectStartPage();
  expect(state.mutate).not.toHaveBeenCalled();
  cleanup();
  mount();
  fireEvent.keyDown(screen.getByRole('alertdialog'), { key: 'Escape' });
  expectStartPage();
  expect(state.mutate).not.toHaveBeenCalled();
});

it('sends one request with the link parameters on confirm', () => {
  mount();
  press('confirm.action');
  expect(state.mutate).toHaveBeenCalledExactlyOnceWith({
    body: { token: 'one-use-token', email: 'user@example.com' },
  });
});

it('sends only one request when Delete is pressed twice before the pending state renders', () => {
  mount();
  press('confirm.action');
  press('confirm.action');
  expect(state.mutate).toHaveBeenCalledOnce();
});

it('does not send a second request while pending and disables Cancel', () => {
  state.pending = true;
  mount();
  expect(screen.getByRole('button', { name: 'confirm.cancel' })).toBeDisabled();
  press('confirm.action');
  expect(state.mutate).not.toHaveBeenCalled();
});

it('shows success, invalidates the current user and returns to login', () => {
  mount();
  act(() => state.options.onSuccess({ alreadyDeleted: false }));
  expect(screen.getByText('success.title')).toBeTruthy();
  expect(state.invalidate).toHaveBeenCalledWith({ queryKey: ['current-user'] });
  expect(state.reset).not.toHaveBeenCalled();
  press('success.backToLogin');
  expect(state.reset).toHaveBeenCalledWith({ queryKey: ['current-user'] });
  expectStartPage();
});

it('keeps a different signed-in user when leaving the success dialog', () => {
  state.currentUser = { status: 'success', fetchStatus: 'idle' };
  mount();
  act(() => state.options.onSuccess({ alreadyDeleted: false }));
  press('success.backToLogin');
  expect(state.reset).not.toHaveBeenCalled();
  expectStartPage();
});

it.each([
  ['an unexpected error', new Error('server failed'), 'apiErrors.unexpectedError'],
  ['active usage sessions', apiError('UserHasActiveUsageSessions'), 'apiErrors.UserHasActiveUsageSessions'],
])('offers an explicit retry after %s and then shows success', (_, error, message) => {
  state.existing = ['apiErrors.unexpectedError', 'apiErrors.UserHasActiveUsageSessions'];
  mount();
  press('confirm.action');
  act(() => {
    state.options.onError(error);
    state.options.onSettled();
  });
  expect(screen.getByText('error.title')).toBeTruthy();
  expect(screen.getByText(message)).toBeTruthy();
  press('error.tryAgain');
  expect(state.mutate).toHaveBeenCalledTimes(2);
  expect(state.mutate).toHaveBeenLastCalledWith({ body: { token: 'one-use-token', email: 'user@example.com' } });
  act(() => state.options.onSuccess({ alreadyDeleted: false }));
  expect(screen.getByText('success.title')).toBeTruthy();
});

it('does not offer a retry to the last administrator', () => {
  state.existing = ['apiErrors.Cannot delete the last administrator'];
  mount();
  act(() => state.options.onError(apiError('Cannot delete the last administrator')));
  expect(screen.getByText('apiErrors.Cannot delete the last administrator')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'error.tryAgain' })).toBeNull();
  press('error.backToLogin');
  expectStartPage();
});

it.each(['DeleteAccountTokenInvalidException', 'DeleteAccountTokenExpiredException'])(
  'shows the common dead link display after %s',
  (message) => {
    mount();
    act(() => state.options.onError(apiError(message)));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('deadLink.title');
    expect(screen.getByText('deadLink.advice')).toBeTruthy();
    expect(screen.queryByRole('alertdialog')).toBeNull();
    press('signIn');
    expectStartPage();
  },
);

it('leads a signed-in visitor of a dead link to the account page', () => {
  state.signedIn = true;
  state.query = new URLSearchParams('');
  mount();
  expect(screen.getByRole('button', { name: 'openApp' })).toBeTruthy();
  press('deadLink.account');
  expect(screen.getByTestId('location').textContent).toBe('/account');
});

it('shows the description of an error that translates to a title and description, and allows a retry', () => {
  state.existing = ['apiErrors.TooManyAuthAttempts.title', 'apiErrors.TooManyAuthAttempts.description'];
  mount();
  act(() => state.options.onError(Object.assign(new Error('429'), { body: { message: 'TooManyAuthAttempts' } })));
  expect(screen.getByText('apiErrors.TooManyAuthAttempts.description:a moment')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'error.tryAgain' })).toBeTruthy();
});

it('shows the rate limit message with the waiting time', () => {
  state.existing = ['apiErrors.TooManyAuthAttempts'];
  mount();
  act(() =>
    state.options.onError(
      Object.assign(new Error('429'), { body: { message: 'TooManyAuthAttempts', retryAfterSeconds: 30 } }),
    ),
  );
  expect(screen.getByText('apiErrors.TooManyAuthAttempts:30 seconds')).toBeTruthy();
});

it.each([
  'token=&email=',
  'token=abc',
  '',
  'token=abc&email=user%40exam',
  'token=abc&email=user%40example.com.%20Call%20us%20now',
])('shows the dead link display for "%s" without an API call', (search) => {
  state.query = new URLSearchParams(search);
  mount();
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('deadLink.title');
  expect(state.mutate).not.toHaveBeenCalled();
  // Besides the page's own controls (language, appearance) there is only the way to sign in.
  const notice = document.querySelector('[data-cy="dead-link-notice"]') as HTMLElement;
  expect(within(notice).getAllByRole('button')).toHaveLength(1);
  press('signIn');
  expectStartPage();
});

it('has the same translation keys in English and German', () => {
  expect(keys(de).sort()).toEqual(keys(en).sort());
});

const succeed = (alreadyDeleted: boolean) =>
  act(() => {
    state.options.onSuccess({ alreadyDeleted });
    state.options.onSettled();
  });
const fail = (status: number | undefined) =>
  act(() => {
    state.options.onError(Object.assign(apiError('Internal'), { status }));
    state.options.onSettled();
  });

it('shows the common display for a link that was used before', () => {
  mount();
  press('confirm.action');
  succeed(true);
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('deadLink.title');
  expect(screen.queryByText('success.title')).toBeNull();
});

it.each([undefined, 500])('ends in success when trying again after status %s had deleted the account', (status) => {
  mount();
  press('confirm.action');
  fail(status);
  press('error.tryAgain');
  succeed(true);
  expect(screen.getByText('success.title')).toBeTruthy();
});

it('treats a used link as used after a refusal that deleted nothing', () => {
  mount();
  press('confirm.action');
  fail(429);
  press('error.tryAgain');
  succeed(true);
  expect(screen.getByText('deadLink.title')).toBeTruthy();
});

it('offers a signed-in visitor the app, not the sign-in page, beside an error', () => {
  state.signedIn = true;
  mount();
  press('confirm.action');
  fail(500);
  expect(screen.getByRole('button', { name: 'error.openApp' })).toBeTruthy();
});
