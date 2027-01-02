import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, vi, expect, it } from 'vitest';
import type { AttraccessFrontendPlugin, PluginSidebarGroup, PluginSidebarItem } from '@attraccess/plugins-frontend-sdk';
import { Providers } from '@attraccess/ui';
import { Sidebar } from './index';
import userEvent from '@testing-library/user-event';
import { PlugIcon } from 'lucide-react';
import { useInstallPromptStore, type BeforeInstallPromptEvent } from '../../../pwa-install/installPrompt';

const state = vi.hoisted(() => ({
  items: [] as PluginSidebarItem[],
  groups: [] as PluginSidebarGroup[],
  plugins: null as
    | {
        plugin: Pick<AttraccessFrontendPlugin, 'getPluginName' | 'getSidebarGroups' | 'getSidebarItems'>;
      }[]
    | null,
  throwGroups: false,
  canManageWago: true,
  granted: [] as string[],
  logout: vi.fn(),
  logoutEverywhere: vi.fn(),
  logoutPending: false,
  canLogoutEverywhere: false,
  offersCentralLogout: true,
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
    user: { id: 1, username: 'operator' },
    hasPermission: (permission: string) =>
      (permission === 'resources.update' && state.canManageWago) || state.granted.includes(permission),
    hasPermissionKey: (permission: string) =>
      (permission === 'resources.update' && state.canManageWago) || state.granted.includes(permission),
    logout: state.logout,
    logoutEverywhere: state.logoutEverywhere,
    logoutEverywhereLabel: 'Logout everywhere',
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
    plugins: state.plugins ?? [
      {
        plugin: {
          getPluginName: () => 'test-plugin',
          getSidebarItems: () => state.items,
          getSidebarGroups: () => {
            if (state.throwGroups) throw new Error('Broken group declaration');
            return state.groups;
          },
        },
      },
    ],
  }),
}));

vi.mock('../../routes/index', () => ({
  useAllRoutes: () => [
    { path: '/wago', authRequired: 'resources.update' },
    { path: '/matter', authRequired: ['matter.devices.read', 'thread.network.read'] },
    { path: '/printers', authRequired: true },
    { path: '/printers/bambulab', authRequired: 'resources.update' },
    { path: '/devices', authRequired: 'resources.update' },
    { path: '/devices/flows', authRequired: 'resources.update' },
    { path: '/forms', authRequired: 'resources.update' },
    { path: '/devices/mqtt/servers', authRequired: 'system.settings.manage' },
  ],
}));

vi.mock('../../../hooks/useOffersCentralLogout', () => ({
  useOffersCentralLogout: () => state.offersCentralLogout,
}));

vi.mock('@attraccess/react-query-client', () => ({
  useGetLicenseInformation: () => ({ data: { modules: [] } }),
  useMessagingGetUnreadCount: () => ({ data: { total: 0 } }),
}));

function CurrentPath() {
  return <output aria-label="Current path">{useLocation().pathname}</output>;
}

function renderSidebar(isCollapsed = false, path = '/resources') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Providers>
        <Sidebar isCollapsed={isCollapsed} toggleCollapsed={vi.fn()} />
        <CurrentPath />
      </Providers>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  state.items = [{ label: 'WAGO', path: '/wago', group: 'devices' }];
  state.groups = [];
  state.plugins = null;
  state.throwGroups = false;
  state.canManageWago = true;
  state.granted = [];
  state.logout.mockClear();
  state.logoutEverywhere.mockClear();
  state.logoutPending = false;
  state.canLogoutEverywhere = false;
  state.offersCentralLogout = true;
});

afterEach(cleanup);

it('has no entry for Companion PCs, which are among all devices, expanded or collapsed', async () => {
  state.granted = ['system.settings.manage'];
  const user = userEvent.setup();
  for (const isCollapsed of [false, true]) {
    const view = renderSidebar(isCollapsed);
    await user.click(screen.getByRole('button', { name: 'Devices' }));
    expect(screen.getByText('MQTT Servers')).toBeVisible();
    expect(screen.queryByText(/Companion/)).toBeNull();
    view.unmount();
  }
});

describe('plugin sidebar placement', () => {
  it('places WAGO only inside Devices even when no built-in device entries are visible', async () => {
    const user = userEvent.setup();
    renderSidebar();

    expect(screen.queryByRole('link', { name: 'WAGO' })).not.toBeInTheDocument();
    const trigger = screen.getByRole('button', { name: 'Devices' });
    await user.click(trigger);

    const devices = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    expect(devices).not.toBeNull();
    if (!devices) throw new Error('Devices panel is missing');
    expect(within(devices).getByRole('link', { name: 'WAGO' })).toHaveAttribute('href', '/wago');
    expect(screen.getAllByRole('link', { name: 'WAGO' })).toHaveLength(1);
  });

  it('includes WAGO in the collapsed Devices menu', async () => {
    const user = userEvent.setup();
    renderSidebar(true);

    expect(screen.queryByTitle('WAGO')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Devices' }));

    expect(within(screen.getByRole('menu', { name: 'Devices' })).getByRole('menuitem', { name: 'WAGO' })).toBeVisible();
  });

  it('shows all devices, Flows and Forms in Devices for operators who only have resources.update', async () => {
    // No plugin entries, so the built-in entries alone have to make the Devices group appear.
    state.items = [];
    const user = userEvent.setup();
    renderSidebar();

    const trigger = screen.getByRole('button', { name: 'Devices' });
    await user.click(trigger);

    const devices = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    if (!devices) throw new Error('Devices panel is missing');
    expect(within(devices).getByRole('link', { name: 'Flows' })).toHaveAttribute('href', '/devices/flows');
    expect(
      within(devices)
        .getAllByRole('link')
        .map((link) => link.getAttribute('href')),
    ).toEqual(['/devices', '/devices/flows', '/forms']);
    expect(within(devices).getByRole('link', { name: 'All devices' })).toHaveAttribute('href', '/devices');
    expect(within(devices).getByRole('link', { name: 'Forms' })).toHaveAttribute('href', '/forms');
  });

  it('includes Flows and Forms in the collapsed Devices menu', async () => {
    state.items = [];
    const user = userEvent.setup();
    renderSidebar(true);

    await user.click(screen.getByRole('button', { name: 'Devices' }));

    const menu = screen.getByRole('menu', { name: 'Devices' });
    expect(within(menu).getByRole('menuitem', { name: 'Flows' })).toBeVisible();
    expect(within(menu).getByRole('menuitem', { name: 'Forms' })).toBeVisible();
    expect(within(menu).getByRole('menuitem', { name: 'All devices' })).toBeVisible();
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(3);
  });

  it('hides WAGO and the empty Devices group without the route permission', () => {
    state.canManageWago = false;
    renderSidebar();

    expect(screen.queryByRole('button', { name: 'Devices' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'WAGO' })).not.toBeInTheDocument();
  });

  it('shows a plugin entry gated on plugin-declared keys only to holders of one of them', async () => {
    state.items = [{ label: 'Matter', path: '/matter', group: 'devices' }];
    state.canManageWago = false;
    const view = renderSidebar();
    expect(screen.queryByRole('button', { name: 'Devices' })).not.toBeInTheDocument();
    view.unmount();

    state.granted = ['thread.network.read'];
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: 'Devices' }));
    expect(screen.getByRole('link', { name: 'Matter' })).toHaveAttribute('href', '/matter');
  });

  it('keeps entries with omitted or unknown groups at the root', () => {
    state.items = [
      { label: 'Existing plugin', path: '/existing' },
      { label: 'Unknown group', path: '/unknown', group: 'unavailable' },
    ];
    renderSidebar();

    expect(screen.getByRole('link', { name: 'Existing plugin' })).toHaveAttribute('href', '/existing');
    expect(screen.getByRole('link', { name: 'Unknown group' })).toHaveAttribute('href', '/unknown');
  });

  it('renders plugin-declared labels and icons and places entries inside the new group', async () => {
    state.groups = [{ id: 'wago-tools', label: 'WAGO Tools', icon: <PlugIcon data-testid="plugin-group-icon" /> }];
    state.items[0].group = 'wago-tools';
    const user = userEvent.setup();
    renderSidebar();

    const trigger = screen.getByRole('button', { name: 'WAGO Tools' });
    expect(within(trigger).getByTestId('plugin-group-icon')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'WAGO' })).not.toBeInTheDocument();
    await user.click(trigger);

    const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
    if (!panel) throw new Error('Plugin group panel is missing');
    expect(within(panel).getByRole('link', { name: 'WAGO' })).toHaveAttribute('href', '/wago');
  });

  it('opens a plugin-declared group in the collapsed sidebar and navigates to its entry', async () => {
    state.groups = [{ id: 'wago-tools', label: 'WAGO Tools' }];
    state.items[0].group = 'wago-tools';
    const user = userEvent.setup();
    renderSidebar(true);

    await user.click(screen.getByRole('button', { name: 'WAGO Tools' }));
    const menu = screen.getByRole('menu', { name: 'WAGO Tools' });
    await user.click(within(menu).getByRole('menuitem', { name: 'WAGO' }));

    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Current path')).toHaveTextContent('/wago');
  });

  it('hides unused custom groups and groups whose entries fail permission checks', () => {
    state.groups = [
      { id: 'wago-tools', label: 'WAGO Tools' },
      { id: 'unused', label: 'Unused group' },
    ];
    state.items[0].group = 'wago-tools';
    state.canManageWago = false;
    renderSidebar();

    expect(screen.queryByRole('button', { name: 'WAGO Tools' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Unused group' })).not.toBeInTheDocument();
  });

  it.each([
    { providerFirst: true, collapsed: false },
    { providerFirst: false, collapsed: false },
    { providerFirst: true, collapsed: true },
    { providerFirst: false, collapsed: true },
  ])(
    'shares a group across plugins (provider first: $providerFirst, collapsed: $collapsed)',
    async ({ providerFirst, collapsed }) => {
      const provider = {
        plugin: {
          getPluginName: () => '3d-printer',
          getSidebarGroups: () => [{ id: '3d-printer', label: '3D Printers' }],
        },
      };
      const consumer = {
        plugin: {
          getPluginName: () => 'bambulab',
          getSidebarItems: () => [{ label: 'BambuLab', path: '/printers/bambulab', group: '3d-printer' }],
        },
      };
      state.plugins = providerFirst ? [provider, consumer] : [consumer, provider];
      const user = userEvent.setup();
      renderSidebar(collapsed);

      expect(screen.queryByRole('link', { name: 'BambuLab' })).not.toBeInTheDocument();
      const trigger = screen.getByRole('button', { name: '3D Printers' });
      await user.click(trigger);

      if (collapsed) {
        const menu = screen.getByRole('menu', { name: '3D Printers' });
        await user.click(within(menu).getByRole('menuitem', { name: 'BambuLab' }));
        expect(screen.getByLabelText('Current path')).toHaveTextContent('/printers/bambulab');
      } else {
        const panel = document.getElementById(trigger.getAttribute('aria-controls') ?? '');
        if (!panel) throw new Error('Shared plugin group panel is missing');
        expect(within(panel).getByRole('link', { name: 'BambuLab' })).toHaveAttribute('href', '/printers/bambulab');
      }
    },
  );

  it.each([
    { configuration: 'BambuLab only', collapsed: false },
    { configuration: 'BambuLab only', collapsed: true },
    { configuration: '3D printer first', collapsed: false },
    { configuration: '3D printer first', collapsed: true },
    { configuration: 'BambuLab first', collapsed: false },
    { configuration: 'BambuLab first', collapsed: true },
  ])(
    'keeps an independently declared shared group ($configuration, collapsed: $collapsed)',
    async ({ configuration, collapsed }) => {
      const printer = {
        plugin: {
          getPluginName: () => '3d-printer',
          getSidebarGroups: () => [{ id: '3d-printer', label: '3D Printers' }],
          getSidebarItems: () => [{ label: 'All printers', path: '/printers', group: '3d-printer' }],
        },
      };
      const bambulab = {
        plugin: {
          getPluginName: () => 'bambulab',
          getSidebarGroups: () => [{ id: '3d-printer', label: '3D Printers' }],
          getSidebarItems: () => [{ label: 'BambuLab', path: '/printers/bambulab', group: '3d-printer' }],
        },
      };
      const standalone = configuration === 'BambuLab only';
      state.plugins = standalone
        ? [bambulab]
        : configuration === '3D printer first'
          ? [printer, bambulab]
          : [bambulab, printer];
      const user = userEvent.setup();
      renderSidebar(collapsed);

      expect(screen.getAllByRole('button', { name: '3D Printers' })).toHaveLength(1);
      expect(screen.queryByRole('link', { name: 'BambuLab' })).not.toBeInTheDocument();
      const trigger = screen.getByRole('button', { name: '3D Printers' });
      await user.click(trigger);

      const panel = collapsed
        ? screen.getByRole('menu', { name: '3D Printers' })
        : document.getElementById(trigger.getAttribute('aria-controls') ?? '');
      if (!panel) throw new Error('Shared printer group is missing');
      const role = collapsed ? 'menuitem' : 'link';
      expect(within(panel).getAllByRole(role)).toHaveLength(standalone ? 1 : 2);
      if (!standalone) expect(within(panel).getByRole(role, { name: 'All printers' })).toBeVisible();

      const entry = within(panel).getByRole(role, { name: 'BambuLab' });
      if (collapsed) {
        await user.click(entry);
        expect(screen.getByLabelText('Current path')).toHaveTextContent('/printers/bambulab');
      } else {
        expect(entry).toHaveAttribute('href', '/printers/bambulab');
      }
    },
  );

  it('keeps host metadata and uses only the first declaration for duplicate custom IDs', async () => {
    state.groups = [
      { id: 'devices', label: 'Replacement devices' },
      { id: 'wago-tools', label: 'WAGO Tools' },
      { id: 'wago-tools', label: 'Duplicate tools' },
    ];
    state.items.push({ label: 'Tools', path: '/tools', group: 'wago-tools' });
    const user = userEvent.setup();
    renderSidebar();

    expect(screen.getByRole('button', { name: 'Devices' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Replacement devices' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Duplicate tools' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'WAGO Tools' }));
    expect(screen.getByRole('link', { name: 'Tools' })).toHaveAttribute('href', '/tools');
  });

  it('preserves navigation when a plugin throws while declaring groups', () => {
    state.throwGroups = true;
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      renderSidebar();

      expect(screen.getByRole('button', { name: 'Devices' })).toBeInTheDocument();
      expect(error).toHaveBeenCalledWith(expect.stringContaining('getSidebarGroups()'), expect.any(Error));
    } finally {
      error.mockRestore();
    }
  });
});

describe('active sidebar entry (ATT-1443)', () => {
  const reservations: PluginSidebarItem[] = [
    { label: 'My reservations', path: '/reservations' },
    { label: 'Manage reservations', path: '/reservations/manage' },
  ];
  const activeLinks = () =>
    screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
      .map((link) => link.textContent);

  it.each([
    { path: '/reservations/manage', active: 'Manage reservations' },
    { path: '/reservations', active: 'My reservations' },
    { path: '/reservations/42', active: 'My reservations' },
    { path: '/resources/7/history', active: 'Resources' },
    // Routes match regardless of case, so the highlight does too.
    { path: '/Reservations/Manage', active: 'Manage reservations' },
    // The helpful links below the main navigation share the one highlight.
    { path: '/changelog', active: 'Changelog' },
  ])('highlights only $active at $path', ({ path, active }) => {
    state.items = reservations;
    renderSidebar(false, path);

    expect(activeLinks()).toEqual([active]);
    expect(screen.getByRole('link', { name: active })).toHaveClass('bg-accent-soft');
  });

  it('highlights nothing on a page without an entry', () => {
    state.items = reservations;
    renderSidebar(false, '/reservationsX');

    expect(activeLinks()).toEqual([]);
  });
});

describe('user menu preferences', () => {
  it('switches the interface language and back from the user menu', async () => {
    const user = userEvent.setup();
    renderSidebar();

    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(screen.getByRole('menuitem', { name: 'Deutsch' }));

    await user.click(await screen.findByRole('button', { name: 'Benutzermenü' }));
    expect(screen.getByRole('menuitem', { name: 'Abmelden' })).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: 'Englisch' }));

    await user.click(await screen.findByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toBeVisible();
  });

  it('opens the account page from the user menu', async () => {
    const user = userEvent.setup();
    renderSidebar();

    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(screen.getByRole('menuitem', { name: 'Account' }));

    expect(screen.getByLabelText('Current path')).toHaveTextContent('/account');
  });

  it('offers "Install app" only while the browser can install Attraccess', async () => {
    const user = userEvent.setup();
    const prompt = vi.fn(() => Promise.resolve());
    useInstallPromptStore.setState({ deferredPrompt: null });
    renderSidebar();

    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.queryByRole('menuitem', { name: 'Install app' })).toBeNull();
    await user.keyboard('{Escape}');

    useInstallPromptStore.setState({
      deferredPrompt: Object.assign(new Event('beforeinstallprompt'), {
        prompt,
        userChoice: Promise.resolve({ outcome: 'dismissed' as const, platform: 'web' }),
      }) as BeforeInstallPromptEvent,
    });
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(screen.getByRole('menuitem', { name: 'Install app' }));

    expect(prompt).toHaveBeenCalledOnce();
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.queryByRole('menuitem', { name: 'Install app' })).toBeNull();
  });
});

describe('account logout actions', () => {
  it('offers no central logout without the SSO module', async () => {
    state.offersCentralLogout = false;
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('menuitem', { name: 'Logout' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: /Logout everywhere/ })).toBeNull();
  });

  it('explains disabled central logout and keeps local logout separate', async () => {
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('menuitem', { name: /Logout everywhere/ })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Requires an SSO session')).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: 'Logout' }));
    expect(state.logout).toHaveBeenCalledOnce();
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
  });

  it('starts central logout from the collapsed menu for an SSO session', async () => {
    state.canLogoutEverywhere = true;
    const user = userEvent.setup();
    renderSidebar(true);
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByText('Other apps depend on provider support')).toBeVisible();
    await user.click(screen.getByRole('menuitem', { name: /Logout everywhere/ }));
    // The confirmation stays after the menu closed.
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out everywhere?' });
    expect(screen.queryByRole('menu')).not.toBeInTheDocument();
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Logout everywhere' }));
    expect(state.logoutEverywhere).toHaveBeenCalledOnce();
    expect(state.logout).not.toHaveBeenCalled();
  });

  it('does not start central logout when the confirmation is cancelled', async () => {
    state.canLogoutEverywhere = true;
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    await user.click(screen.getByRole('menuitem', { name: /Logout everywhere/ }));
    const dialog = await screen.findByRole('alertdialog', { name: 'Log out everywhere?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument());
    expect(state.logoutEverywhere).not.toHaveBeenCalled();
  });

  it('disables both actions while logout is pending', async () => {
    state.canLogoutEverywhere = true;
    state.logoutPending = true;
    const user = userEvent.setup();
    renderSidebar();
    await user.click(screen.getByRole('button', { name: 'User menu' }));
    expect(screen.getByRole('menuitem', { name: 'Signing out' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('menuitem', { name: /Logout everywhere/ })).toHaveAttribute('aria-disabled', 'true');
  });
});

describe('notification bell', () => {
  it('sits beside the collapse toggle in the expanded sidebar', () => {
    renderSidebar();

    const buttons = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    const bell = buttons.indexOf('Notifications');
    expect(bell).toBeGreaterThanOrEqual(0);
    expect(buttons[bell - 1]).toBe('System alerts');
    expect(buttons[bell + 1]).toBe('Collapse sidebar');
  });

  it('comes after the expand toggle in the collapsed rail, in the order they are shown', () => {
    renderSidebar(true);

    const buttons = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    const toggle = buttons.indexOf('Expand sidebar');
    expect(toggle).toBeGreaterThanOrEqual(0);
    expect(buttons[toggle + 1]).toBe('Notifications');
    expect(buttons[toggle + 2]).toBe('System alerts');
  });
});

describe('sidebar width marker', () => {
  // The install card reads it to sit right of the sidebar instead of behind it (ATT-1150).
  it.each([
    [false, 'expanded'],
    [true, 'collapsed'],
  ])('marks the sidebar collapsed=%s as %s', (collapsed, marker) => {
    const { container } = renderSidebar(collapsed);

    expect(container.querySelector('aside')).toHaveAttribute('data-sidebar', marker);
  });
});
