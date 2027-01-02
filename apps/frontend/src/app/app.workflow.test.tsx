import type { PropsWithChildren } from 'react';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from './app';
import { hideSystemAlerts, useHiddenSystemAlerts } from '../components/SystemAlertBanner/useHiddenSystemAlerts';
import { useSignInMemory } from './unauthorized/useSignInMemory';
const state = vi.hoisted(() => ({
  authenticated: false,
  setup: false,
  twoFactorLoading: false,
  liveUserId: undefined as number | undefined,
  initialized: false,
  status: undefined as 'loading' | 'authenticated' | 'unauthenticated' | 'error' | undefined,
  fetching: false,
  retry: vi.fn(),
  touch: false,
  ptr: true,
  invalidate: vi.fn(),
  sync: vi.fn(),
  add: vi.fn(),
  remove: vi.fn(),
  developmentLicense: false,
}));
vi.mock('../hooks/useAuth', () => ({
  useAuth: () => ({
    isInitialized: state.initialized,
    authStatus:
      state.status ?? (!state.initialized ? 'loading' : state.authenticated ? 'authenticated' : 'unauthenticated'),
    retryCurrentUser: state.retry,
    isCurrentUserFetching: state.fetching,
    isAuthenticated: state.authenticated,
    needsTwoFactorSetup: state.setup,
    isTwoFactorStatusLoading: state.twoFactorLoading,
    user: state.authenticated ? { id: 1 } : null,
    hasPermission: () => true,
    hasPermissionKey: () => true,
  }),
}));
vi.mock('../utils/live-updates', () => ({
  LiveUpdatesProvider: ({ userId, children }: PropsWithChildren<{ userId?: number }>) => {
    state.liveUserId = userId;
    return children;
  },
}));
vi.mock('../hooks/useLocaleSync', () => ({ useLocaleSync: state.sync }));
vi.mock('../stores/ptr.store', () => ({ usePtrStore: () => ({ pullToRefreshIsEnabled: state.ptr }) }));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('@attraccess/react-query-client', () => ({
  client: { setConfig: () => undefined, interceptors: { request: { use: () => 0 } } },
  // The app-wide enrollment link dialog asks whether readers are licensed.
  useGetLicenseInformation: () => ({ data: undefined, isPending: true, fetchStatus: 'idle' }),
  useInfo: () => ({ data: { name: 'Attraccess API', status: 'ok', developmentLicense: state.developmentLicense } }),
}));
const useAllRoutesMock = vi.hoisted(() => vi.fn());
vi.mock('./routes', () => ({ useAllRoutes: useAllRoutesMock }));
vi.mock('./plugins/sessionStart/HostSessionStart', () => ({ HostSessionStart: () => null }));
vi.mock('./layout/layout', () => ({
  Layout: ({ children, isFullHeight }: PropsWithChildren<{ isFullHeight?: boolean }>) => (
    <main data-full-height={String(!!isFullHeight)}>{children}</main>
  ),
}));
vi.mock('../components/toastProvider', () => ({ ToastProvider: ({ children }: PropsWithChildren) => children }));
vi.mock('../components/attraccessUserActionsBridge', () => ({
  AttraccessUserActionsBridge: ({ children }: PropsWithChildren) => children,
}));
vi.mock('../components/supervisorApproval/SupervisorApprovalListener', () => ({
  SupervisorApprovalListener: () => <p>Supervisor listener</p>,
}));
vi.mock('./billing/sessionSummary', () => ({
  SessionBillingSummary: () => <p>Session billing listener</p>,
}));
vi.mock('./mass-introduction/MassIntroductionRedeemModal', () => ({ MassIntroductionRedeemModal: () => null }));
vi.mock('../components/themeToggle', () => ({ ThemeToggle: () => <button>Theme</button> }));
vi.mock('../components/bootScreen', () => ({ BootScreen: () => <p>Starting app</p> }));
vi.mock('./unauthorized/unauthorized', () => ({
  Unauthorized: ({ view }: { view?: string }) => <p>{view ? `Signed-out page: ${view}` : 'Sign in'}</p>,
}));
vi.mock('./unauthorized/unauthorized-layout/layout', () => ({
  UnauthorizedLayout: ({ children }: PropsWithChildren) => <div data-testid="unauthorized-layout">{children}</div>,
}));
vi.mock('./verify-email', () => ({ VerifyEmail: () => <p>Verify email page</p> }));
vi.mock('./reset-password/resetPassword', () => ({ ResetPassword: () => null }));
vi.mock('./accept-invitation', () => ({ AcceptInvitation: () => null }));
vi.mock('./two-factor-gate', () => ({ TwoFactorGate: ({ children }: PropsWithChildren) => children }));
vi.mock('./kiosk/KioskGuard', () => ({ KioskGuard: () => null }));
vi.mock('./dashboard/pinnablePages', () => ({
  PinnablePagesProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock('./dashboard/widgets/DashboardWidgetsProvider', () => ({
  DashboardWidgetsProvider: ({ children }: PropsWithChildren) => children,
}));
vi.mock('./dashboard/DashboardPinToggle', () => ({ DashboardPinHeaderAccessory: () => null }));
vi.mock('./not-found', () => ({ NotFound: () => <p>Not found</p> }));
vi.mock('../pwa-install', () => ({
  InstallAppButton: () => <button>Install app</button>,
  InstallAppPrompts: () => <p>Install prompts</p>,
}));
vi.mock('../components/pullToRefresh', () => ({
  PullToRefresh: ({ children, onRefresh }: PropsWithChildren<{ onRefresh: () => void }>) => (
    <>
      <button onClick={onRefresh}>Refresh gesture</button>
      {children}
    </>
  ),
}));
beforeEach(() => {
  vi.clearAllMocks();
  state.authenticated = false;
  state.setup = false;
  state.twoFactorLoading = false;
  state.liveUserId = undefined;
  state.initialized = false;
  state.status = undefined;
  state.fetching = false;
  state.touch = false;
  state.ptr = true;
  state.developmentLicense = false;
  useAllRoutesMock.mockReturnValue([{ path: '/', element: <p>Home route</p>, authRequired: false }]);
  vi.spyOn(window, 'matchMedia').mockImplementation((query) => ({
    matches: state.touch,
    media: query,
    onchange: null,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: state.add,
    removeEventListener: state.remove,
    dispatchEvent: vi.fn(),
  }));
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('shows the boot screen before initialization, then routes the authenticated app', () => {
  const view = render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(screen.getByText('Starting app')).toBeInTheDocument();
  expect(screen.queryByText('Supervisor listener')).toBeNull();
  expect(screen.queryByText('Session billing listener')).toBeNull();
  view.unmount();
  state.initialized = true;
  state.authenticated = true;
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(screen.getByText('Home route')).toBeInTheDocument();
  expect(screen.getByText('Install prompts')).toBeInTheDocument();
  expect(screen.getByText('Supervisor listener')).toBeInTheDocument();
  expect(screen.getByText('Session billing listener')).toBeInTheDocument();
  expect(state.sync).toHaveBeenCalled();
});
it('renders /verify-email inside the unauthorized layout so its actions stay scrollable on small phones', () => {
  state.initialized = true;
  render(
    <MemoryRouter initialEntries={['/verify-email?token=t&email=a%40b.c']}>
      <App />
    </MemoryRouter>,
  );
  expect(screen.getByTestId('unauthorized-layout')).toContainElement(screen.getByText('Verify email page'));
});
it.each([
  ['/register', 'register'],
  ['/forgot-password', 'forgotPassword'],
])('opens %s as a page of its own for visitors', (path, view) => {
  state.initialized = true;
  state.status = 'unauthenticated';
  renderApp(path);
  expect(screen.getByText(`Signed-out page: ${view}`)).toBeInTheDocument();
});
it('refreshes queries during two-factor setup, and only for touch devices', () => {
  state.authenticated = true;
  state.setup = true;
  state.touch = true;
  const view = render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Refresh gesture' }));
  expect(state.invalidate).toHaveBeenCalledWith();
  const handler = state.add.mock.calls.find(([event]) => event === 'change')?.[1];
  act(() => handler({ matches: false }));
  expect(screen.queryByRole('button', { name: 'Refresh gesture' })).toBeNull();
  view.unmount();
  expect(state.remove).toHaveBeenCalledWith('change', handler);
});
it('respects a disabled pull-to-refresh preference on touch devices', () => {
  state.touch = true;
  state.ptr = false;
  render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(screen.queryByRole('button', { name: 'Refresh gesture' })).toBeNull();
});

it('waits for two-factor status and required setup before enabling the live transport', () => {
  state.authenticated = true;
  state.initialized = true;
  state.twoFactorLoading = true;
  const app = (
    <MemoryRouter>
      <App />
    </MemoryRouter>
  );
  const view = render(app);
  expect(state.liveUserId).toBeUndefined();
  state.twoFactorLoading = false;
  state.setup = true;
  view.rerender(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(state.liveUserId).toBeUndefined();
  state.setup = false;
  view.rerender(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(state.liveUserId).toBe(1);
});

it('floats no controls over the pages and keeps the install prompts out of kiosk mode', () => {
  const view = render(
    <MemoryRouter>
      <App />
    </MemoryRouter>,
  );
  expect(screen.getByText('Install prompts')).toBeInTheDocument();
  // The pages carry their controls themselves (SignedOutControls), and every page here is a stub.
  expect(screen.queryByRole('button', { name: 'Theme' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Install app' })).toBeNull();
  view.unmount();

  render(
    <MemoryRouter initialEntries={['/kiosk/resources/1']}>
      <App />
    </MemoryRouter>,
  );
  expect(screen.queryByText('Install prompts')).toBeNull();
});

const renderApp = (path = '/') =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );

it('shows the boot screen, not the sign-in page, while the current user is still loading', () => {
  state.initialized = true;
  state.status = 'loading';
  renderApp();
  expect(screen.getByText('Starting app')).toBeInTheDocument();
  expect(screen.queryByText('Home route')).toBeNull();
  expect(screen.queryByText('Sign in')).toBeNull();
});

it('shows a full-page error with Retry instead of the sign-in page when the current user cannot be loaded', () => {
  state.initialized = true;
  state.status = 'error';
  renderApp();
  expect(screen.getByText('The app could not load your sign-in status.')).toBeInTheDocument();
  expect(screen.getByText('This is not a sign-out.')).toBeInTheDocument();
  expect(screen.queryByText('Home route')).toBeNull();
  expect(screen.queryByText('Sign in')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(state.retry).toHaveBeenCalledOnce();
});

it('shows the pending Retry button while the current user is loaded again', () => {
  state.initialized = true;
  state.status = 'error';
  state.fetching = true;
  renderApp();
  expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
});

it('gates public routes on the first current-user answer too', () => {
  state.initialized = true;
  state.status = 'error';
  renderApp('/verify-email?token=t&email=a%40b.c');
  expect(screen.queryByText('Verify email page')).toBeNull();
  expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
});

it('shows the sign-in page for an unauthenticated user on an auth-required route', () => {
  useAllRoutesMock.mockReturnValue([{ path: '/', element: <p>Home route</p>, authRequired: true }]);
  state.initialized = true;
  state.status = 'unauthenticated';
  renderApp();
  expect(screen.getByText('Sign in')).toBeInTheDocument();
  expect(screen.queryByText('Home route')).toBeNull();
});

it('shows the development-license banner above every page, signed in or not, while the API reports one', () => {
  useAllRoutesMock.mockReturnValue([{ path: '/', element: <p>Home route</p>, authRequired: true }]);
  state.developmentLicense = true;
  const banner = () => screen.getByText('Development license: not valid for production use');

  const boot = renderApp();
  expect(screen.getByText('Starting app')).toBeInTheDocument();
  expect(banner()).toBeInTheDocument();
  boot.unmount();

  state.initialized = true;
  state.status = 'unauthenticated';
  const signIn = renderApp();
  expect(screen.getByText('Sign in')).toBeInTheDocument();
  expect(banner()).toBeInTheDocument();
  signIn.unmount();

  state.status = 'authenticated';
  state.authenticated = true;
  renderApp();
  expect(screen.getByText('Home route')).toBeInTheDocument();
  expect(banner()).toBeInTheDocument();
});

it.each([
  ['/editor/7', 'Editor', 'true'],
  ['/editor', 'List', 'false'],
])('gives only the page that asks for it the full height: %s', (path, page, isFullHeight) => {
  useAllRoutesMock.mockReturnValue([
    { path: '/editor', element: <p>List</p>, authRequired: true },
    { path: '/editor/:id', element: <p>Editor</p>, authRequired: true, fullHeight: true },
  ]);
  state.initialized = true;
  state.status = 'authenticated';
  state.authenticated = true;
  renderApp(path);

  expect(screen.getByText(page).closest('main')).toHaveAttribute('data-full-height', isFullHeight);
});

it('puts bare pages in a scroll box of the visible height, so the banner cannot push their bottom out of reach', () => {
  useAllRoutesMock.mockReturnValue([
    { path: '/wall', element: <p>Wall display</p>, authRequired: false, noLayout: true },
  ]);
  state.initialized = true;
  state.status = 'unauthenticated';
  state.developmentLicense = true;
  renderApp('/wall');

  expect(screen.getByText('Development license: not valid for production use')).toBeInTheDocument();
  expect(screen.getByText('Wall display').parentElement).toHaveClass('h-[var(--vvh,100dvh)]', 'overflow-y-auto');
});

it('shows no development-license banner while the API reports none', () => {
  state.initialized = true;
  state.authenticated = true;
  renderApp();
  expect(screen.getByText('Home route')).toBeInTheDocument();
  expect(screen.queryByText(/Development license/)).toBeNull();
});
it('forgets hidden system alerts when the user signs out', () => {
  state.initialized = true;
  state.authenticated = true;
  const page = () => (
    <MemoryRouter>
      <App />
    </MemoryRouter>
  );
  const view = render(page());
  const hidden = renderHook(() => useHiddenSystemAlerts());
  act(() => hideSystemAlerts([{ key: 'mqtt', openedAt: '2026-12-19T08:12:00Z' }]));
  expect(hidden.result.current.hasHidden).toBe(true);

  state.authenticated = false;
  view.rerender(page());

  expect(hidden.result.current.hasHidden).toBe(false);
});

it('forgets the identifier typed at sign-in once someone is signed in, however they signed in', () => {
  state.initialized = true;
  useSignInMemory.setState({ identifier: 'jane@example.org' });
  const tree = () => (
    <MemoryRouter>
      <App />
    </MemoryRouter>
  );
  const view = render(tree());
  expect(useSignInMemory.getState().identifier).toBe('jane@example.org');

  state.authenticated = true;
  view.rerender(tree());
  expect(useSignInMemory.getState().identifier).toBe('');
});
