import '@testing-library/jest-dom/vitest';
import { createContext, useContext } from 'react';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginSidebarGroup, PluginSidebarItem } from '@attraccess/plugins-frontend-sdk';
import { PageHeader, PageHeaderTitleProvider, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Providers } from '@attraccess/ui';
import { useInstallPromptStore } from '../../../pwa-install/installPrompt';
import { MobileAppBar } from './MobileAppBar';
import { MobileNavigation } from './MobileNavigation';

const state = vi.hoisted(() => ({
  items: [] as PluginSidebarItem[],
  groups: [] as PluginSidebarGroup[],
  denied: [] as string[],
  modules: [] as string[],
  unread: 0,
  logout: vi.fn(),
  logoutEverywhere: vi.fn(),
  logoutPending: false,
  canLogoutEverywhere: true,
}));

// The bell and the alert icon read their data themselves; they are tested next to their components.
vi.mock('../../notifications/centre/NotificationBell', () => ({
  NotificationBell: () => <button type="button">Notifications</button>,
}));
vi.mock('../../../components/SystemAlertBanner/SystemAlertIcon', () => ({
  SystemAlertIcon: () => <button type="button">System alerts</button>,
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'amaker', firstName: 'Alex', lastName: 'Maker' },
    hasPermission: (permission: string) => !state.denied.includes(permission),
    hasPermissionKey: (permission: string) => !state.denied.includes(permission),
    logout: state.logout,
    logoutEverywhere: state.logoutEverywhere,
    logoutEverywhereLabel: 'Log out everywhere',
    logoutEverywhereConfirmTitle: 'Log out everywhere?',
    logoutEverywhereConfirmMessage: 'You will be signed out of Attraccess here.',
    logoutUnavailableReason: 'Requires an SSO session',
    logoutPending: state.logoutPending,
    canLogoutEverywhere: state.canLogoutEverywhere,
    logoutPendingLabel: 'Signing out',
    logoutProviderNotice: 'Other apps depend on provider support',
  }),
}));

vi.mock('../../plugins/plugin.state', () => ({
  default: () => ({
    plugins: [
      {
        plugin: {
          getPluginName: () => 'test-plugin',
          getSidebarItems: () => state.items,
          getSidebarGroups: () => state.groups,
        },
      },
    ],
  }),
}));

// Every entry needs the permission named like its path, so a test hides one by denying that path.
vi.mock('../../routes/index', () => ({
  useAllRoutes: () =>
    ['/dashboard', '/resources', '/projects', '/messages', '/users', '/settings'].map((path) => ({
      path,
      authRequired: path,
    })),
}));

vi.mock('../../../hooks/useOffersCentralLogout', () => ({ useOffersCentralLogout: () => true }));

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: { valid: true, modules: state.modules } }),
  useMessagingGetUnreadCount: () => ({ data: { total: state.unread } }),
}));

function CurrentPath() {
  const navigate = useNavigate();
  return (
    <>
      <output aria-label="Current path">{useLocation().pathname}</output>
      <button type="button" onClick={() => navigate('/somewhere-else')}>
        Navigate elsewhere
      </button>
    </>
  );
}

function renderMobile(path = '/resources', page: React.ReactNode = <input aria-label="Message" />) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Providers>
        <PageHeaderTitleProvider>
          <MobileAppBar />
          <main>
            {page}
            <CurrentPath />
          </main>
          <MobileNavigation />
        </PageHeaderTitleProvider>
      </Providers>
    </MemoryRouter>,
  );
}

const tabBar = () => screen.getByRole('navigation', { name: 'Main navigation' });
const appBarTitle = () => document.querySelector('[data-cy="mobile-app-bar-title"]') as HTMLElement;
const moreButton = () => document.querySelector('[data-cy="mobile-tab-more"]') as HTMLButtonElement;
const sheet = () => screen.queryByRole('dialog', { name: 'More' });
const byCy = (name: string) => document.querySelector(`[data-cy="${name}"]`) as HTMLElement;
const currentPath = () => screen.getByLabelText('Current path').textContent;
const waitForClosed = () => waitFor(() => expect(sheet()).not.toBeInTheDocument());

async function openSheet() {
  const user = userEvent.setup();
  await user.click(moreButton());
  expect(sheet()).toBeInTheDocument();
  return user;
}

beforeEach(() => {
  state.items = [];
  state.groups = [];
  state.denied = [];
  state.modules = ['attractap', 'billing'];
  state.unread = 0;
  state.logout.mockClear();
  state.logoutEverywhere.mockClear();
  state.logoutPending = false;
  state.canLogoutEverywhere = true;
  useTranslationState.setState({ language: 'en' });
  useInstallPromptStore.setState({ deferredPrompt: null });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe('mobile tab bar', () => {
  it('shows the four tab pages and More, marking the current one', () => {
    renderMobile('/resources/7');

    const links = within(tabBar()).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      '/dashboard',
      '/resources',
      '/projects',
      '/messages',
    ]);
    expect(links.map((link) => link.getAttribute('aria-current'))).toEqual([null, 'page', null, null]);
    expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
    expect(moreButton()).not.toHaveAttribute('aria-current');
    expect(moreButton()).toHaveTextContent('More');
  });

  it('leaves the slot of a page the user cannot see empty instead of moving others up', () => {
    state.denied = ['/projects'];
    renderMobile();

    const slots = Array.from(tabBar().children).filter((slot) => slot.getAttribute('data-cy') !== 'mobile-tab-pill');
    expect(slots.map((slot) => slot.getAttribute('data-cy'))).toEqual([
      'mobile-tab-dashboard',
      'mobile-tab-resources',
      null,
      'mobile-tab-messages',
      'mobile-tab-more',
    ]);
    expect(slots[2]).toBeEmptyDOMElement();
    expect(tabBar()).toHaveClass('grid-cols-5');
  });

  it('marks Dashboard on "/", which shows the dashboard without a sidebar entry', () => {
    renderMobile('/');

    expect(byCy('mobile-tab-dashboard')).toHaveAttribute('aria-current', 'page');
    expect(moreButton()).not.toHaveAttribute('aria-current');
  });

  it.each(['/resources/7', '/'])('does not claim the tab page %s for More while no tab can be shown yet', (path) => {
    state.denied = ['/dashboard', '/resources', '/projects', '/messages'];
    renderMobile(path);

    expect(moreButton()).not.toHaveAttribute('aria-current');
  });

  it.each([
    [0, null],
    [3, '3'],
    [99, '99'],
    [100, '99+'],
  ])('shows %s unread messages as %s', (unread, badge) => {
    state.unread = unread;
    renderMobile();

    expect(byCy('mobile-tab-messages').querySelector('[data-cy="mobile-tab-badge"]')?.textContent ?? null).toBe(badge);
    // Screen readers hear the exact count and what it counts, after the label.
    expect(byCy('mobile-tab-messages')).toHaveAccessibleName(
      badge ? new RegExp(`^Messages ?, ${unread} unread$`) : 'Messages',
    );
  });

  it.each(['/users', '/account', '/changelog'])('marks More as current on %s, which has no tab', (path) => {
    renderMobile(path);

    expect(moreButton()).toHaveAttribute('aria-current', 'page');
    expect(within(tabBar()).queryAllByRole('link', { current: 'page' })).toEqual([]);
  });

  it('turns More into "Close menu" with an X while the sheet is open, and keeps the current tab marked', async () => {
    renderMobile();
    await openSheet();

    expect(moreButton()).toHaveAttribute('aria-expanded', 'true');
    expect(moreButton()).toHaveAccessibleName('Close menu');
    expect(moreButton().querySelector('.lucide-x')).not.toBeNull();
    expect(moreButton().getAttribute('aria-controls')).toBe(sheet()?.id);
    expect(byCy('mobile-tab-resources')).toHaveAttribute('aria-current', 'page');
    // One shared pill sits on the "More" slot while the sheet is open.
    expect(byCy('mobile-tab-pill').style.translate).toBe('400% 0');
  });
});

describe('"More" sheet', () => {
  it('keeps the tab bar reachable while the rest of the page is inert', async () => {
    renderMobile();
    await openSheet();

    expect(tabBar().closest('[inert]')).toBeNull();
    expect(screen.getByLabelText('Current path', { selector: 'output' }).closest('[inert]')).not.toBeNull();
  });

  it('takes focus, closes on Escape and returns focus to More', async () => {
    renderMobile();
    const user = await openSheet();
    await waitFor(() => expect(sheet()).toContainElement(document.activeElement as HTMLElement));

    await user.keyboard('{Escape}');

    await waitForClosed();
    await waitFor(() => expect(moreButton()).toHaveFocus());
  });

  it('closes on a second tap on More', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(moreButton());

    await waitForClosed();
    expect(moreButton()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes on a tap on the backdrop', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(document.querySelector('[data-slot="drawer-backdrop"]') as HTMLElement);

    await waitForClosed();
  });

  it('navigates and closes when a tab is tapped while it is open', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-tab-projects'));

    expect(currentPath()).toBe('/projects');
    await waitForClosed();
  });

  it('closes when the current tab is tapped again', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-tab-resources'));

    await waitForClosed();
  });

  it('navigates and closes when a tile or a chip is tapped', async () => {
    renderMobile();
    let user = await openSheet();
    await user.click(byCy('mobile-more-tile-users'));
    expect(currentPath()).toBe('/users');
    await waitForClosed();

    user = await openSheet();
    await user.click(byCy('mobile-more-chip-changelog'));
    expect(currentPath()).toBe('/changelog');
    await waitForClosed();
  });

  it('closes when the path changes from elsewhere', async () => {
    renderMobile();
    await openSheet();

    // The button is inert behind the modal, as a redirect would not need it to be.
    act(() => screen.getByText('Navigate elsewhere').click());

    await waitForClosed();
  });

  it('closes on back within the same path, but not when the page replaces its own query', async () => {
    let navigate: ReturnType<typeof useNavigate> = () => undefined;
    function Page() {
      navigate = useNavigate();
      return null;
    }
    renderMobile('/messages', <Page />);
    act(() => void navigate('/messages?conversation=1'));
    await openSheet();

    act(() => void navigate('/messages?conversation=1&page=2', { replace: true }));
    expect(sheet()).toBeInTheDocument();

    act(() => void navigate(-1));
    await waitForClosed();
  });

  it('closes when a redirect replaces the page with another one', async () => {
    let navigate: ReturnType<typeof useNavigate> = () => undefined;
    function Page() {
      navigate = useNavigate();
      return null;
    }
    renderMobile('/resources', <Page />);
    await openSheet();

    act(() => void navigate('/login', { replace: true }));

    await waitForClosed();
  });

  it('closes when another dialog opens above it, but not for its own menus', async () => {
    renderMobile();
    const user = await openSheet();
    await user.click(byCy('mobile-overflow-button'));
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(sheet()).toBeInTheDocument();

    // Such as the donation prompt or a supervisor approval, which open without a tap.
    const other = document.createElement('div');
    other.setAttribute('role', 'dialog');
    act(() => void document.body.append(other));

    await waitForClosed();
    other.remove();
  });

  it('stays open while the design, motion and language are changed in its menu', async () => {
    localStorage.setItem('heroui-theme', 'light');
    renderMobile();
    const user = await openSheet();
    await user.click(byCy('mobile-overflow-button'));

    await user.click(byCy('mobile-theme-item'));
    await user.click(byCy('mobile-motion-item'));
    expect(byCy('mobile-theme-item')).toHaveAccessibleName('Design (Dark)');
    expect(byCy('mobile-motion-item')).toHaveAccessibleName('Motion (Full)');
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(sheet()).toBeInTheDocument();

    await user.click(screen.getByRole('menuitemradio', { name: 'Deutsch' }));
    expect(screen.getByRole('dialog', { name: 'Mehr' })).toBeInTheDocument();
  });

  it('keeps the "log out everywhere" confirmation open after the sheet closes for it', async () => {
    renderMobile();
    const user = await openSheet();
    await user.click(byCy('mobile-overflow-button'));
    await user.click(screen.getByRole('menuitem', { name: /Log out everywhere/ }));

    // The confirmation is another dialog, so the sheet makes way for it; the confirmation itself stays.
    await waitForClosed();
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out everywhere?' });
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Log out everywhere' }));

    expect(state.logoutEverywhere).toHaveBeenCalledOnce();
  });

  it('closes on Escape from a focused tab and focuses More', async () => {
    renderMobile();
    const user = await openSheet();

    act(() => byCy('mobile-tab-projects').focus());
    await user.keyboard('{Escape}');

    await waitForClosed();
    await waitFor(() => expect(moreButton()).toHaveFocus());
  });

  it('lists the other pages as tiles, grouped like the sidebar', async () => {
    state.items = [
      { label: 'Reservations', path: '/reservations' },
      { label: 'WAGO', path: '/wago', group: 'devices' },
      { label: 'BambuLab', path: '/printers/bambulab', group: '3d-printer' },
    ];
    state.groups = [
      { id: '3d-printer', label: '3D Printers' },
      { id: 'unused', label: 'Unused group' },
    ];
    renderMobile();
    await openSheet();

    const dialog = sheet() as HTMLElement;
    const tiles = (list: HTMLElement) =>
      within(list)
        .getAllByRole('link')
        .map((link) => link.textContent);
    const [mainList] = within(dialog).getAllByRole('list');
    expect(tiles(mainList)).toEqual(['RFID Cards', 'Billing', 'Statistics', 'Users', 'Settings', 'Reservations']);
    expect(
      within(dialog)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Devices', '3D Printers']);
    expect(tiles(within(dialog).getByRole('region', { name: 'Devices' }))).toEqual([
      'All devices',
      'Attractaps',
      'Flows',
      'Forms',
      'MQTT',
      'WAGO',
    ]);
    expect(tiles(within(dialog).getByRole('region', { name: '3D Printers' }))).toEqual(['BambuLab']);
  });

  it('leaves out the tile of a page the user cannot see', async () => {
    state.denied = ['/users'];
    renderMobile();
    await openSheet();

    expect(byCy('mobile-more-tile-users')).toBeNull();
    expect(byCy('mobile-more-tile-settings')).not.toBeNull();
  });

  it('uses German short labels and falls back to the full label', async () => {
    useTranslationState.setState({ language: 'de' });
    renderMobile();
    const user = userEvent.setup();
    await user.click(moreButton());

    const dialog = screen.getByRole('dialog', { name: 'Mehr' });
    // Short label, with the full one for screen readers.
    expect(within(dialog).getByRole('link', { name: 'Attractap (RFID-Terminal)' })).toHaveTextContent(/^Attractaps$/);
    expect(within(dialog).queryByRole('link', { name: /Companion/ })).toBeNull();
    // No short label: the sidebar's.
    expect(within(dialog).getByRole('link', { name: 'Einstellungen' })).toBeInTheDocument();
    expect(moreButton()).toHaveAccessibleName('Menü schließen');
  });

  it('highlights only the tile of the current page', async () => {
    renderMobile('/users/12');
    await openSheet();

    const current = within(sheet() as HTMLElement).getAllByRole('link', { current: 'page' });
    expect(current).toEqual([byCy('mobile-more-tile-users')]);
    expect(current[0].firstElementChild).toHaveClass('bg-accent');
  });

  it('offers the help links in order, external ones in a new tab', async () => {
    renderMobile('/dependencies');
    await openSheet();

    const chips = Array.from(document.querySelectorAll('[data-cy^="mobile-more-chip-"]'));
    expect(chips.map((chip) => chip.getAttribute('data-cy')?.replace('mobile-more-chip-', ''))).toEqual([
      'docs',
      'printables',
      'changelog',
      'dependencies',
      'reportBug',
      'requestFeature',
    ]);
    for (const key of ['docs', 'reportBug', 'requestFeature']) {
      expect(byCy(`mobile-more-chip-${key}`)).toHaveAttribute('target', '_blank');
      expect(byCy(`mobile-more-chip-${key}`).getAttribute('rel')).toContain('noopener');
    }
    expect(byCy('mobile-more-chip-printables')).not.toHaveAttribute('target');
    expect(byCy('mobile-more-chip-dependencies')).toHaveAttribute('aria-current', 'page');
  });

  it.each([
    ['/dependencies', 'mobile-more-chip-dependencies'],
    ['/account', 'mobile-account-link'],
  ])('marks exactly one entry as current on %s', async (path, current) => {
    renderMobile(path);
    await openSheet();

    expect(within(sheet() as HTMLElement).getAllByRole('link', { current: 'page' })).toEqual([byCy(current)]);
  });
});

describe('mobile app bar', () => {
  it('carries the notification bell and the system alert icon', () => {
    renderMobile();

    const bar = within(byCy('mobile-app-bar'));
    expect(bar.getByRole('button', { name: 'Notifications' })).toBeInTheDocument();
    expect(bar.getByRole('button', { name: 'System alerts' })).toBeInTheDocument();
  });

  it("shows the page header's title, hidden from screen readers", () => {
    renderMobile('/resources/7', <PageHeader title="Laser cutter" />);

    expect(appBarTitle()).toHaveTextContent('Laser cutter');
    expect(appBarTitle()).toHaveAttribute('aria-hidden', 'true');
    expect(screen.queryByRole('button', { name: 'Back' })).not.toBeInTheDocument();
  });

  it("runs the page header's back action", async () => {
    const user = userEvent.setup();
    renderMobile('/resources/7', <PageHeader title="Laser cutter" backTo="/resources" />);

    await user.click(screen.getByRole('button', { name: 'Back' }));

    expect(currentPath()).toBe('/resources');
  });

  it("falls back to the entry's label when the title fails outside the page", () => {
    const InPage = createContext(false);
    function Name() {
      if (!useContext(InPage)) throw new Error('Rendered outside the page');
      return <>Laser cutter</>;
    }
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    renderMobile(
      '/resources/7',
      <InPage.Provider value>
        <PageHeader title={<Name />} />
      </InPage.Provider>,
    );

    expect(appBarTitle()).toHaveTextContent('Resources');
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Laser cutter');
  });

  it.each([
    ['/resources/7', 'Resources'],
    ['/changelog', 'Changelog'],
    ['/devices/mqtt/servers', 'MQTT Servers'],
    ['/account', 'Attraccess'],
  ])('falls back at %s without a page header to %s', (path, title) => {
    renderMobile(path);

    expect(appBarTitle()).toHaveTextContent(title);
    expect(appBarTitle()).not.toHaveAttribute('aria-hidden');
  });
});
