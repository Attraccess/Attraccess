import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { usePtrStore } from '../../stores/ptr.store';
import { useToastPlacementStore } from '../../stores/toastPlacement.store';
import { Layout } from './layout';
import { UnauthorizedLayout } from '../unauthorized/unauthorized-layout/layout';
const state = vi.hoisted(() => ({
  authenticated: true,
  needsTwoFactorSetup: false,
  invalidate: vi.fn(),
  mediaListeners: new Set<() => void>(),
  live: {} as { enabled: boolean; onUpdate: () => void },
}));
vi.mock('../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));

vi.mock('../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 7 },
    isAuthenticated: state.authenticated,
    needsTwoFactorSetup: state.needsTwoFactorSetup,
  }),
}));
vi.mock('@tanstack/react-query', () => ({ useQueryClient: () => ({ invalidateQueries: state.invalidate }) }));
vi.mock('@attraccess/react-query-client', () => ({
  useGetBillingTransactionsKey: 'transactions',
  UseGetBillingBalanceKeyFn: ({ path: { userId } }: { path: { userId: number } }) => ['balance', userId],
}));
vi.mock('../billing/dashboard/summary/live-updates', () => ({
  useLiveTransactionUpdates: (options: typeof state.live) => {
    state.live = options;
  },
}));
vi.mock('./sidebar/index', () => ({
  Sidebar: ({ isCollapsed, toggleCollapsed }: { isCollapsed: boolean; toggleCollapsed: () => void }) => (
    <aside>
      <span>Sidebar {isCollapsed ? 'collapsed' : 'expanded'}</span>
      <button onClick={toggleCollapsed}>Collapse</button>
    </aside>
  ),
}));
vi.mock('./mobile/MobileAppBar', () => ({ MobileAppBar: () => <header>Mobile app bar</header> }));
vi.mock('./mobile/MobileNavigation', () => ({ MobileNavigation: () => <nav>Mobile navigation</nav> }));
vi.mock('../../components/DonationPrompt', () => ({ DonationPrompt: () => <div>Donation prompt</div> }));
vi.mock('../../components/UpdateNotificationBanner', () => ({
  UpdateNotificationBanner: () => <div>Update banner</div>,
}));
vi.mock('../../components/PluginRestartBanner', () => ({
  PluginRestartBanner: () => <div>Plugin restart banner</div>,
}));
vi.mock('../../components/SignedOutControls', () => ({ SignedOutControls: () => <div>Signed-out controls</div> }));
vi.mock('../serverNotAvailable', () => ({ ServerNotAvailable: () => <div>Server status</div> }));
vi.mock('../messaging/GlobalMessagingLive', () => ({
  GlobalMessagingLive: ({ enabled }: { enabled: boolean }) => <div>Messaging {String(enabled)}</div>,
}));
vi.mock('../notifications/GlobalSystemNotificationsLive', () => ({
  GlobalSystemNotificationsLive: ({ enabled }: { enabled: boolean }) => <div>Notifications {String(enabled)}</div>,
}));
vi.mock('../notifications/GlobalPushNotifications', () => ({
  GlobalPushNotifications: ({ enabled }: { enabled: boolean }) => <div>Push {String(enabled)}</div>,
}));
vi.mock('../../components/LicenseMissingBanner', () => ({
  LicenseMissingBanner: () => <div>License missing banner</div>,
}));
vi.mock('../../components/SystemAlertBanner', () => ({ SystemAlertBanner: () => <div>System alert banner</div> }));
vi.mock('../notifications/centre/NotificationCentreLive', () => ({
  NotificationCentreLive: ({ enabled }: { enabled: boolean }) => <div>Notification centre {String(enabled)}</div>,
}));
vi.mock('../notifications/centre/NotificationCentreDrawer', () => ({ NotificationCentreDrawer: () => null }));
function Page() {
  const navigate = useNavigate();
  return (
    <Layout>
      <button onClick={() => navigate('/next')}>Navigate</button>
      <div>Page contents</div>
    </Layout>
  );
}
function resizeTo(width: number) {
  act(() => {
    window.innerWidth = width;
    state.mediaListeners.forEach((listener) => listener());
  });
}
function open() {
  return render(
    <MemoryRouter>
      <Page />
    </MemoryRouter>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  state.authenticated = true;
  state.needsTwoFactorSetup = false;
  Object.defineProperty(window, 'innerWidth', { configurable: true, writable: true, value: 1200 });
  state.mediaListeners.clear();
  vi.mocked(window.matchMedia).mockImplementation(
    (query) =>
      ({
        matches: window.innerWidth >= 768,
        media: query,
        addEventListener: (_type: string, listener: () => void) => state.mediaListeners.add(listener),
        removeEventListener: (_type: string, listener: () => void) => state.mediaListeners.delete(listener),
      }) as unknown as MediaQueryList,
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it('renders unauthenticated content with server status and disables live subscriptions', () => {
  state.authenticated = false;
  open();
  expect(screen.getByText('Page contents')).toBeTruthy();
  expect(screen.getByText('Server status')).toBeTruthy();
  expect(screen.queryByRole('complementary')).toBeNull();
  expect(screen.queryByText('License missing banner')).toBeNull();
  expect(state.live.enabled).toBe(false);
});
it('gives signed-out pages the normal page margin and one set of controls', () => {
  state.authenticated = false;
  open();
  expect(screen.getAllByText('Signed-out controls')).toHaveLength(1);
  expect(screen.getByText('Page contents').parentElement).toHaveClass('p-4', 'md:p-6', 'lg:p-8');
});
it('leaves the margin and the controls to a page that brings its own full-page layout', () => {
  state.authenticated = false;
  const page = (content: ReactNode) => (
    <MemoryRouter>
      <Layout>{content}</Layout>
    </MemoryRouter>
  );
  const { container, rerender } = render(page(<UnauthorizedLayout>Sign in</UnauthorizedLayout>));
  expect(screen.getAllByText('Signed-out controls')).toHaveLength(1);
  expect(screen.getAllByRole('main')).toHaveLength(1);
  expect(container.querySelector('.p-4')).toBeNull();

  rerender(page(<p>Changelog</p>));
  expect(screen.getAllByText('Signed-out controls')).toHaveLength(1);
  expect(screen.getByRole('main')).toHaveClass('p-4');
});
it('gives a signed-out page of full height the whole area below the controls', () => {
  state.authenticated = false;
  render(
    <MemoryRouter>
      <Layout isFullHeight>Editor</Layout>
    </MemoryRouter>,
  );
  expect(screen.getByRole('main')).toHaveClass('flex-1', 'min-h-0', 'overflow-hidden');
  expect(screen.getByRole('main')).not.toHaveClass('p-4');
});
it('keeps the mobile bars out of the unauthenticated layout below md', () => {
  state.authenticated = false;
  window.innerWidth = 390;
  open();
  expect(screen.getByText('Page contents')).toBeTruthy();
  expect(screen.queryByText('Mobile app bar')).toBeNull();
  expect(screen.queryByText('Mobile navigation')).toBeNull();
});
it('leaves a page of full height its own scrolling, and pulling it down does not reload it', () => {
  const page = (isFullHeight: boolean) => (
    <MemoryRouter>
      <Layout isFullHeight={isFullHeight}>
        <p>Editor</p>
      </Layout>
    </MemoryRouter>
  );
  const { rerender } = render(page(true));
  expect(screen.getByRole('main')).toHaveClass('overflow-hidden');
  expect(screen.getByRole('main')).not.toHaveClass('p-4');
  expect(usePtrStore.getState().pullToRefreshIsEnabled).toBe(false);
  // Its buttons are where toasts would lie.
  expect(useToastPlacementStore.getState().isBottomTaken).toBe(true);
  rerender(page(false));
  expect(screen.getByRole('main')).toHaveClass('overflow-auto', 'p-4');
  expect(usePtrStore.getState().pullToRefreshIsEnabled).toBe(true);
  expect(useToastPlacementStore.getState().isBottomTaken).toBe(false);
});
it('persists the desktop sidebar collapse', () => {
  const view = open();
  expect(screen.getByText('Sidebar expanded')).toBeTruthy();
  expect(screen.getByText('Plugin restart banner')).toBeTruthy();
  expect(screen.queryByText('Mobile app bar')).toBeNull();
  expect(screen.queryByText('Mobile navigation')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
  expect(screen.getByText('Sidebar collapsed')).toBeTruthy();
  expect(localStorage.getItem('attraccess.sidebar-collapsed')).toBe('true');
  view.unmount();
  open();
  expect(screen.getByText('Sidebar collapsed')).toBeTruthy();
});
it('swaps the sidebar for the mobile bars below md without remounting the page', () => {
  const view = open();
  const page = screen.getByText('Page contents');
  resizeTo(390);
  expect(screen.queryByRole('complementary')).toBeNull();
  const shell = view.container.querySelector('[data-app-shell]') as HTMLElement;
  // The bar, the scrolling content and the tab bar stack in one column, in this order.
  expect(shell.textContent).toMatch(/Mobile app bar.*Server status.*Page contents.*Mobile navigation/);
  expect(screen.getByText('Page contents')).toBe(page);
  resizeTo(1200);
  expect(screen.getByRole('complementary')).toBeTruthy();
  expect(screen.queryByText('Mobile navigation')).toBeNull();
  expect(screen.getByText('Page contents')).toBe(page);
});
it('refreshes billing data on live updates and gates subscriptions during two-factor setup', () => {
  const view = open();
  expect(state.live.enabled).toBe(true);
  act(() => state.live.onUpdate());
  expect(state.invalidate.mock.calls).toEqual([[{ queryKey: ['transactions'] }], [{ queryKey: ['balance', 7] }]]);
  expect(screen.getByText('Messaging true')).toBeTruthy();
  view.unmount();
  state.needsTwoFactorSetup = true;
  open();
  expect(state.live.enabled).toBe(false);
  expect(screen.getByText('Messaging false')).toBeTruthy();
  expect(screen.getByText('Notifications false')).toBeTruthy();
  expect(screen.getByText('Push false')).toBeTruthy();
});
it('shows the system alert banner and keeps the notification centre live once signed in', () => {
  const view = open();
  expect(screen.getByText('System alert banner')).toBeTruthy();
  expect(screen.getByText('License missing banner')).toBeTruthy();
  expect(screen.getByText('Notification centre true')).toBeTruthy();
  view.unmount();
  // During two-factor setup the user cannot act on an alert yet.
  state.needsTwoFactorSetup = true;
  open();
  expect(screen.queryByText('System alert banner')).toBeNull();
  expect(screen.queryByText('License missing banner')).toBeNull();
  expect(screen.getByText('Notification centre false')).toBeTruthy();
});

it('keeps public navigation usable when the storage getter is unavailable', () => {
  state.authenticated = false;
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => {
    throw new DOMException('Storage is blocked', 'SecurityError');
  });
  open();
  expect(screen.getByText('Page contents')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Navigate' }));
  expect(screen.getByText('Page contents')).toBeTruthy();
});
it('keeps sidebar collapse usable in memory when storage reads and writes fail', () => {
  vi.spyOn(localStorage, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage read is blocked', 'SecurityError');
  });
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage write is blocked', 'QuotaExceededError');
  });
  open();
  expect(screen.getByText('Sidebar expanded')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
  expect(screen.getByText('Sidebar collapsed')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Collapse' }));
  expect(screen.getByText('Sidebar expanded')).toBeTruthy();
});
