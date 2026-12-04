import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PluginSidebarGroup, PluginSidebarItem } from '@attraccess/plugins-frontend-sdk';
import { PageHeader, PageHeaderTitleProvider, useTranslationState } from '@attraccess/plugins-frontend-ui';
import { Providers } from '@attraccess/ui';
import { useInstallPromptStore, type BeforeInstallPromptEvent } from '../../../pwa-install/installPrompt';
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

vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({
    user: { id: 1, username: 'amaker', firstName: 'Alex', lastName: 'Maker' },
    hasPermission: (permission: string) => !state.denied.includes(permission),
    hasPermissionKey: (permission: string) => !state.denied.includes(permission),
    logout: state.logout,
    logoutEverywhere: state.logoutEverywhere,
    logoutEverywhereLabel: 'Log out everywhere',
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

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: { modules: state.modules } }),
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

    const slots = Array.from(tabBar().children);
    expect(slots.map((slot) => slot.getAttribute('data-cy'))).toEqual([
      'mobile-tab-dashboard',
      'mobile-tab-resources',
      null,
      'mobile-tab-messages',
      'mobile-tab-more',
    ]);
    expect(slots[2]).toBeEmptyDOMElement();
  });

  it('marks Dashboard on "/", which shows the dashboard without a sidebar entry', () => {
    renderMobile('/');

    expect(byCy('mobile-tab-dashboard')).toHaveAttribute('aria-current', 'page');
    expect(moreButton()).not.toHaveAttribute('aria-current');
  });

  it('does not claim a tab page for More while no tab can be shown yet', () => {
    state.denied = ['/dashboard', '/resources', '/projects', '/messages'];
    renderMobile('/resources/7');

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
  });
});

describe('"More" sheet', () => {
  it('keeps the tab bar reachable while the rest of the page is inert', async () => {
    renderMobile();
    await openSheet();

    expect(tabBar().closest('[inert]')).toBeNull();
    expect(screen.getByLabelText('Current path', { selector: 'output' }).closest('[inert]')).not.toBeNull();
  });

  it('closes on Escape and returns focus to More', async () => {
    renderMobile();
    const user = await openSheet();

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
    expect(tiles(mainList)).toEqual(['RFID-Cards', 'Billing', 'CSV Export', 'Users', 'Settings', 'Reservations']);
    expect(
      within(dialog)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Devices', '3D Printers']);
    expect(tiles(within(dialog).getByRole('region', { name: 'Devices' }))).toEqual([
      'Readers',
      'Flows',
      'Forms',
      'MQTT',
      'Companion',
      'WAGO',
    ]);
    expect(tiles(within(dialog).getByRole('region', { name: '3D Printers' }))).toEqual(['BambuLab']);
  });

  it('uses German short labels and falls back to the full label', async () => {
    useTranslationState.setState({ language: 'de' });
    renderMobile();
    const user = userEvent.setup();
    await user.click(moreButton());

    const dialog = screen.getByRole('dialog', { name: 'Mehr' });
    // Short label.
    expect(within(dialog).getByRole('link', { name: 'Lesegeräte' })).toBeInTheDocument();
    expect(within(dialog).getByRole('link', { name: 'Companion' })).toBeInTheDocument();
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
});

describe('"More" sheet account row', () => {
  it('links the user to the account page', async () => {
    renderMobile();
    const user = await openSheet();

    const account = byCy('mobile-account-link');
    expect(account).toHaveTextContent('AM');
    expect(account).toHaveTextContent('Alex Maker');
    expect(account).toHaveTextContent('Account & security');
    await user.click(account);

    expect(currentPath()).toBe('/account');
    await waitForClosed();
  });

  it('cycles the design from light to dark to system', async () => {
    localStorage.setItem('heroui-theme', 'light');
    renderMobile();
    const user = await openSheet();
    const toggle = byCy('mobile-theme-toggle');

    expect(toggle).toHaveAccessibleName('Design (Light)');
    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Design (Dark)');
    await user.click(toggle);
    expect(toggle).toHaveAccessibleName('Design (System)');
  });

  it('switches between English and German', async () => {
    renderMobile();
    const user = await openSheet();
    const toggle = byCy('mobile-language-toggle');

    expect(toggle).toHaveTextContent('EN');
    await user.click(toggle);
    expect(toggle).toHaveTextContent('DE');
    expect(toggle).toHaveAccessibleName('Sprache (DE)');
    await user.click(toggle);
    expect(toggle).toHaveTextContent('EN');
  });

  it('logs out directly', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-logout-button'));

    expect(state.logout).toHaveBeenCalledOnce();
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
  });

  it('disables logout while it is pending', async () => {
    state.logoutPending = true;
    renderMobile();
    await openSheet();

    expect(byCy('mobile-logout-button')).toBeDisabled();
    expect(byCy('mobile-logout-button')).toHaveAccessibleName('Signing out');
  });

  it('logs out everywhere from the overflow menu, also by keyboard', async () => {
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-overflow-button'));
    expect(screen.getByText('Other apps depend on provider support')).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Install app' })).not.toBeInTheDocument();
    screen.getByRole('menuitem', { name: /Log out everywhere/ }).focus();
    await user.keyboard('{Enter}');

    expect(state.logoutEverywhere).toHaveBeenCalledOnce();
    expect(sheet()).toBeInTheDocument();
  });

  it('explains why logging out everywhere is unavailable', async () => {
    state.canLogoutEverywhere = false;
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-overflow-button'));

    expect(screen.getByRole('menuitem', { name: /Log out everywhere/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Requires an SSO session')).toBeInTheDocument();
  });

  it('offers "Install app" while the browser can install Attraccess', async () => {
    const prompt = vi.fn(() => Promise.resolve());
    useInstallPromptStore.setState({
      deferredPrompt: Object.assign(new Event('beforeinstallprompt'), {
        prompt,
        userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
      }) as BeforeInstallPromptEvent,
    });
    renderMobile();
    const user = await openSheet();

    await user.click(byCy('mobile-overflow-button'));
    await user.click(screen.getByRole('menuitem', { name: 'Install app' }));

    expect(prompt).toHaveBeenCalledOnce();
  });
});

describe('on-screen keyboard', () => {
  function stubViewport(height: number, scale = 1) {
    const viewport = Object.assign(new EventTarget(), { height, scale });
    vi.stubGlobal('visualViewport', viewport);
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 800 });
    return (next: number) => {
      viewport.height = next;
      act(() => void viewport.dispatchEvent(new Event('resize')));
    };
  }
  const tabBarShown = () => document.querySelector('[data-cy="mobile-tab-bar"]') !== null;

  it('hides the tab bar while a text field has the keyboard open', async () => {
    const resize = stubViewport(800);
    renderMobile();
    act(() => screen.getByLabelText('Message').focus());

    resize(450);
    expect(tabBarShown()).toBe(false);

    resize(800);
    expect(tabBarShown()).toBe(true);
  });

  it('brings the bar back when the field loses focus', async () => {
    const resize = stubViewport(800);
    renderMobile();
    act(() => screen.getByLabelText('Message').focus());
    resize(450);

    act(() => screen.getByLabelText('Message').blur());

    await waitFor(() => expect(tabBarShown()).toBe(true));
  });

  it.each([
    ['a hardware keyboard, which only adds a small accessory bar', 740, 1, true],
    ['pinch zoom', 400, 2, true],
  ])('keeps the bar for %s', (_case, height, scale, shown) => {
    const resize = stubViewport(800, scale);
    renderMobile();
    act(() => screen.getByLabelText('Message').focus());

    resize(height);

    expect(tabBarShown()).toBe(shown);
  });

  it('keeps the bar while no text field has focus', () => {
    const resize = stubViewport(800);
    renderMobile();

    resize(450);

    expect(tabBarShown()).toBe(true);
  });
});

describe('mobile app bar', () => {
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
