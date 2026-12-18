// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, configure, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configuredSettings, detail, node, nodeList, status } from './test-utils/fixtures';
import { ALL_KEYS, renderMatter, signIn } from './test-utils/renderMatter';

const api = vi.hoisted(() => ({
  getSettings: vi.fn(),
  getStatus: vi.fn(),
  saveSettings: vi.fn(),
  removeSettings: vi.fn(),
  reconnect: vi.fn(),
}));
const devices = vi.hoisted(() => ({
  listNodes: vi.fn(),
  getNode: vi.fn(),
  getEndpointState: vi.fn(),
  getNodeHistory: vi.fn(),
}));
const fabric = vi.hoisted(() => ({ getFabricStatus: vi.fn() }));
vi.mock('./api', () => api);
vi.mock('./devices/api', async (original) => ({ ...(await original<typeof import('./devices/api')>()), ...devices }));
vi.mock('./fabric/api', () => fabric);

// The page marks its parts with `data-cy`, like the rest of Attraccess.
configure({ testIdAttribute: 'data-cy' });

const where = () => screen.getByTestId('location').textContent;
const navigation = () => screen.getByTestId('location').getAttribute('data-navigation');
const tabNames = () => screen.getAllByRole('tab').map((tab) => tab.textContent);

beforeEach(() => {
  api.getStatus.mockResolvedValue(status());
  api.getSettings.mockResolvedValue(configuredSettings);
  devices.listNodes.mockResolvedValue(nodeList());
  devices.getNodeHistory.mockResolvedValue({ status: 'ok', items: [], nextCursor: null });
  devices.getEndpointState.mockResolvedValue({ nodeId: '1', endpointId: 1, states: [], capabilities: [] });
  fabric.getFabricStatus.mockRejectedValue(new Error('not needed'));
  signIn(...ALL_KEYS);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('tabs and permissions', () => {
  it('shows all six tabs, in order, to a user with every permission', async () => {
    renderMatter('/settings');
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    expect(tabNames()).toEqual([
      'Network',
      'Thread Network',
      'Infrastructure',
      'Batteries',
      'Health',
      'Software Updates',
    ]);
  });

  it.each([
    [['matter.devices.read'], ['Network', 'Infrastructure', 'Batteries', 'Health', 'Software Updates']],
    [
      ['matter.devices.read', 'matter.devices.manage'],
      ['Network', 'Infrastructure', 'Batteries', 'Health', 'Software Updates'],
    ],
    [['thread.network.read'], ['Thread Network', 'Health']],
    [
      ['matter.devices.read', 'matter.devices.commission'],
      ['Network', 'Infrastructure', 'Batteries', 'Health', 'Software Updates'],
    ],
    [
      ['matter.devices.read', 'thread.network.read'],
      ['Network', 'Thread Network', 'Infrastructure', 'Batteries', 'Health', 'Software Updates'],
    ],
  ])('offers exactly the tabs %j allow', async (keys, expected) => {
    signIn(...keys);
    renderMatter('/settings?matterTab=health');
    await screen.findByRole('tablist');
    expect(tabNames()).toEqual(expected);
  });

  it.each([['matter.devices.manage'], ['matter.devices.commission']])(
    'shows a no-access notice, and no tab, to a user whose key %s opens nothing here',
    async (key) => {
      signIn(key);
      renderMatter('/settings');
      expect(await screen.findByText('Matter devices are hidden')).toBeInTheDocument();
      expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
      expect(api.getStatus).not.toHaveBeenCalled();
      expect(devices.listNodes).not.toHaveBeenCalled();
    },
  );

  it('only loads, with no notice and no request, until the host has pushed the auth state', async () => {
    const { setMatterAuthData } = await import('./permissions');
    act(() => setMatterAuthData(null));
    renderMatter('/settings');
    expect(screen.getByTestId('matter-page-loading')).toBeInTheDocument();
    expect(screen.queryByText('Matter devices are hidden')).not.toBeInTheDocument();
    expect(api.getStatus).not.toHaveBeenCalled();
    expect(devices.listNodes).not.toHaveBeenCalled();
    signIn('matter.devices.read');
    expect(await screen.findByRole('tablist')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-page-loading')).not.toBeInTheDocument();
  });

  it('never requests what the permissions would get a 403 for', async () => {
    signIn('thread.network.read');
    renderMatter('/matter/health');
    await screen.findByTestId('matter-health-thread');
    expect(api.getStatus).not.toHaveBeenCalled();
    expect(api.getSettings).not.toHaveBeenCalled();
    expect(devices.listNodes).not.toHaveBeenCalled();
    expect(devices.getNodeHistory).not.toHaveBeenCalled();
    expect(fabric.getFabricStatus).not.toHaveBeenCalled();
    // The Matter cards are not rendered for a Thread-only user.
    expect(screen.queryByTestId('matter-health-connection')).not.toBeInTheDocument();
  });

  it('loads settings only for managers', async () => {
    signIn('matter.devices.read');
    renderMatter('/matter/infrastructure');
    await screen.findByTestId('matter-infrastructure-tab');
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(api.getSettings).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(/Sidecar URL/)).not.toBeInTheDocument();
  });
});

describe('no request a role would get a 403 for, on any route', () => {
  // What each request needs, as MATTER_OPERATIONS (backend/permissions.ts) says: status, nodes, endpoint state,
  // history, fabric and both live topics need matter.devices.read; the settings need matter.devices.manage.
  const READ = 'matter.devices.read';
  const MANAGE = 'matter.devices.manage';
  const needsRead = () => ({
    getStatus: api.getStatus,
    listNodes: devices.listNodes,
    getNode: devices.getNode,
    getEndpointState: devices.getEndpointState,
    getNodeHistory: devices.getNodeHistory,
    getFabricStatus: fabric.getFabricStatus,
  });
  const ROLES: Record<string, string[]> = {
    read: [READ],
    'read+manage': [READ, MANAGE],
    thread: ['thread.network.read'],
    commission: ['matter.devices.commission'],
    'commission+thread': ['matter.devices.commission', 'thread.network.read'],
    'manage only': [MANAGE],
  };
  const ROUTES = [
    '/matter',
    '/matter/devices/1',
    '/matter/infrastructure',
    '/matter/batteries',
    '/matter/thread',
    '/devices/new/matter/device',
    '/matter/health',
    '/matter/updates',
    '/settings',
  ];

  it.each(Object.keys(ROLES).flatMap((role) => ROUTES.map((route) => [role, route] as const)))(
    '%s on %s',
    async (role, route) => {
      const keys = ROLES[role];
      devices.getNode.mockResolvedValue(detail('1', { endpoints: [] }));
      signIn(...keys);
      const { live } = renderMatter(route);
      await waitFor(() => expect(screen.queryByTestId('matter-page-loading')).not.toBeInTheDocument());
      // Let the tab's first requests and subscriptions start.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 50)));
      const topics = live.subscribed.map((entry) => entry.topic.split(':').pop());
      if (!keys.includes(READ)) {
        for (const [name, request] of Object.entries(needsRead())) {
          expect(request, `${name} needs ${READ}`).not.toHaveBeenCalled();
        }
        expect(topics).not.toContain('devices');
        expect(topics).not.toContain('device-state');
      }
      if (!(keys.includes(READ) && keys.includes(MANAGE))) expect(api.getSettings).not.toHaveBeenCalled();
    },
  );
});

describe('the old addresses, deep links and the tab in the URL', () => {
  it.each([
    ['/matter', '/devices?provider=matter'],
    ['/matter/devices', '/devices?provider=matter'],
    ['/matter/devices/7', '/devices/matter/7'],
    ['/matter/devices/abc', '/devices?provider=matter'],
    ['/matter/devices/7/endpoints', '/devices/matter/7/endpoints'],
    ['/matter/devices/7/health', '/devices/matter/7/node'],
    ['/matter/devices/7/details', '/devices/matter/7/node'],
    ['/matter/devices/7/history', '/devices/matter/7/history'],
    ['/matter/devices/7/unknown', '/devices/matter/7'],
    ['/matter/devices/abc/details', '/devices?provider=matter'],
    ['/matter/commissioning', '/devices/new/matter'],
    ['/matter/batteries', '/settings?matterTab=batteries'],
    ['/matter/infrastructure', '/settings?matterTab=infrastructure'],
    ['/matter/thread', '/settings?matterTab=thread'],
    ['/matter/health', '/settings?matterTab=health'],
    ['/matter/updates', '/settings?matterTab=updates'],
  ])('redirects %s to %s, replacing the entry', async (path, expected) => {
    const { back } = renderMatter(path, { before: '/elsewhere' });
    await waitFor(() => expect(where()).toBe(expected));
    expect(navigation()).toBe('REPLACE');
    // The old address is gone from the history: back leaves instead of redirecting again.
    back();
    await waitFor(() => expect(where()).toBe('/elsewhere'));
  });

  it.each([
    ['network', 'matter-tab-network'],
    ['infrastructure', 'matter-tab-infrastructure'],
    ['thread', 'matter-tab-thread'],
    ['batteries', 'matter-tab-batteries'],
    ['health', 'matter-tab-health'],
    ['updates', 'matter-tab-updates'],
  ])('opens the tab of the deep link ?matterTab=%s', async (tab, testId) => {
    renderMatter(`/settings?matterTab=${tab}`);
    expect(await screen.findByTestId(testId)).toBeInTheDocument();
  });

  it('opens the first tab without a tab in the URL', async () => {
    renderMatter('/settings');
    expect(await screen.findByTestId('matter-tab-network')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Network' })).toHaveAttribute('aria-selected', 'true');
  });

  it('falls back to the first allowed tab for a tab the user may not see', async () => {
    signIn('matter.devices.read');
    renderMatter('/settings?matterTab=thread');
    expect(await screen.findByTestId('matter-tab-network')).toBeInTheDocument();
    expect(screen.queryByTestId('matter-tab-thread')).not.toBeInTheDocument();
  });

  it('keeps the URL in step with the tab switches, without a history entry per switch', async () => {
    const user = userEvent.setup();
    const { back } = renderMatter('/settings', { before: '/elsewhere' });
    await user.click(await screen.findByRole('tab', { name: 'Health' }));
    expect(where()).toBe('/settings?matterTab=health');
    expect(navigation()).toBe('REPLACE');
    await user.click(screen.getByRole('tab', { name: 'Software Updates' }));
    expect(where()).toBe('/settings?matterTab=updates');
    expect(await screen.findByTestId('matter-tab-updates')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Software Updates' })).toHaveAttribute('aria-selected', 'true');
    back();
    await waitFor(() => expect(where()).toBe('/elsewhere'));
  });
});

describe('responsive navigation', () => {
  const pickerOf = () => document.querySelector('[data-cy="matter-tabs-mobile-picker"]') as HTMLElement;

  it('offers a picker below sm instead of the tab row, and the picker switches the tab', async () => {
    const user = userEvent.setup();
    renderMatter('/settings', { before: '/elsewhere' });
    const tablist = await screen.findByRole('tablist');
    const picker = pickerOf();
    expect(picker).toBeInTheDocument();
    // The picker lives in the block hidden from `sm` up; the tab row is hidden below it.
    expect(picker.closest('.mt\\:sm\\:hidden')).not.toBeNull();
    expect(tablist.closest('.mt\\:hidden.mt\\:sm\\:block')).not.toBeNull();
    await user.click(within(picker).getByRole('button'));
    await user.click(await screen.findByRole('option', { name: 'Health' }));
    expect(where()).toBe('/settings?matterTab=health');
    expect(navigation()).toBe('REPLACE');
    expect(await screen.findByTestId('matter-tab-health')).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Health' })).toHaveAttribute('aria-selected', 'true');
  });

  it('lists only the visible tabs in the picker', async () => {
    const user = userEvent.setup();
    signIn('thread.network.read');
    renderMatter('/settings?matterTab=thread');
    await screen.findByRole('tablist');
    await user.click(within(pickerOf()).getByRole('button'));
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['Thread Network', 'Health']);
  });
});

describe('the degraded banner', () => {
  it.each([
    ['unavailable', 'Matter sidecar unreachable'],
    ['unauthorized', 'Matter sidecar rejected the token'],
    ['incompatible', 'Matter sidecar is incompatible'],
    ['misconfigured', 'Matter connection is misconfigured'],
  ] as const)('explains %s on every tab and links to Infrastructure', async (reason, title) => {
    const user = userEvent.setup();
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason, nextRetryAt: '2026-11-06T10:01:00.000Z' }));
    renderMatter('/settings');
    const banner = await screen.findByTestId('matter-banners');
    expect(within(banner).getByText(title)).toBeInTheDocument();
    expect(within(banner).getByText(/Next attempt/)).toBeInTheDocument();
    await user.click(within(banner).getByRole('button', { name: 'Open Infrastructure' }));
    expect(where()).toBe('/settings?matterTab=infrastructure');
    // On Infrastructure it does not link to itself.
    expect(screen.queryByRole('button', { name: 'Open Infrastructure' })).not.toBeInTheDocument();
  });

  it('says the sidecar is not set up, and has no retry, when nothing is configured', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'not_configured', sidecar: null, capabilities: null }));
    renderMatter('/matter/health');
    expect(within(await screen.findByTestId('matter-banners')).getByText('Matter is not set up')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry now' })).not.toBeInTheDocument();
  });

  it('shows the insecure transport warning on every tab', async () => {
    api.getStatus.mockResolvedValue(status({ insecureTransport: true }));
    renderMatter('/matter/updates');
    expect(await screen.findByText('Insecure connection')).toBeInTheDocument();
  });

  it('says nothing while the sidecar is connected', async () => {
    renderMatter('/settings');
    await screen.findByTestId('matter-tab-network');
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(screen.queryByTestId('matter-degraded-banner')).not.toBeInTheDocument();
  });

  it('keeps the rest of the page usable while the sidecar is down', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable' }));
    devices.listNodes.mockResolvedValue(nodeList(node('1', { nodeLabel: 'Lamp' })));
    renderMatter('/matter/updates');
    expect(await screen.findByText('Lamp')).toBeInTheDocument();
    expect(await screen.findByText('Matter sidecar unreachable')).toBeInTheDocument();
  });

  it('retries now for managers and shows the answer', async () => {
    const user = userEvent.setup();
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable' }));
    api.reconnect.mockResolvedValue(status());
    renderMatter('/settings');
    await user.click(await screen.findByRole('button', { name: 'Retry now' }));
    await waitFor(() => expect(api.reconnect).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByTestId('matter-degraded-banner')).not.toBeInTheDocument());
  });

  it('reports a failed retry', async () => {
    const user = userEvent.setup();
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable' }));
    api.reconnect.mockRejectedValue(new Error('Request failed (HTTP 500).'));
    renderMatter('/settings');
    await user.click(await screen.findByRole('button', { name: 'Retry now' }));
    expect(await screen.findByText(/Retrying failed: Request failed \(HTTP 500\)\./)).toBeInTheDocument();
  });

  it('offers a read-only user no retry', async () => {
    signIn('matter.devices.read');
    api.getStatus.mockResolvedValue(status({ state: 'degraded', reason: 'unavailable' }));
    renderMatter('/settings');
    expect(await screen.findByText('Matter sidecar unreachable')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry now' })).not.toBeInTheDocument();
    expect(screen.getByText(/ask an administrator/i)).toBeInTheDocument();
  });

  it('says the connection is being set up while the sidecar is connecting', async () => {
    api.getStatus.mockResolvedValue(status({ state: 'connecting' }));
    renderMatter('/settings');
    const banner = await screen.findByTestId('matter-degraded-banner');
    expect(banner).toHaveTextContent(/Connecting since/);
  });

  it('shows no banner, but the error where the status is shown, when the status cannot be loaded', async () => {
    api.getStatus.mockRejectedValue(new Error('Request failed (HTTP 503).'));
    renderMatter('/settings');
    await screen.findByTestId('matter-tab-network');
    await waitFor(() => expect(api.getStatus).toHaveBeenCalled());
    expect(screen.queryByTestId('matter-banners')).not.toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole('tab', { name: 'Health' }));
    expect(await screen.findByTestId('matter-health-connection-error')).toHaveTextContent('HTTP 503');
    expect(screen.getByTestId('matter-health-connection-fix')).toBeInTheDocument();
  });
});

describe('Health with Matter and Thread read', () => {
  it('shows the Matter cards and the Thread card together', async () => {
    signIn('matter.devices.read', 'thread.network.read');
    renderMatter('/matter/health');
    expect(await screen.findByTestId('matter-health-connection')).toBeInTheDocument();
    expect(screen.getByTestId('matter-health-fabric')).toBeInTheDocument();
    expect(screen.getByTestId('matter-health-storage')).toBeInTheDocument();
    expect(screen.getByTestId('matter-health-thread')).toBeInTheDocument();
  });
});
