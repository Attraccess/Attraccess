import {
  configure,
  act,
  cleanup,
  fireEvent,
  render as rtlRender,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { RabbitmqConnectionsPanel } from './connections/RabbitmqConnectionsPanel';
import { RabbitmqStatsPanel, STATS_POLL_INTERVAL_MS } from './stats/RabbitmqStatsPanel';
import { RabbitmqUserPanel } from './users/RabbitmqUserPanel';
import { useCapabilities } from './capabilities';
import { useDetection } from './detection/detection';
import { usePolledResource } from './usePolledResource';
import RabbitmqPlugin, { RabbitmqDetailSlot } from './plugin';
import { RabbitmqListBadge } from './users/RabbitmqListBadge';
import { setRabbitmqAuthData } from './access';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';

// Coverage instrumentation plus parallel nx tasks make renders slow.
configure({ asyncUtilTimeout: 10_000 });

/** The panels' tables keep their sort and search in the URL. */
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });
const request = vi.hoisted(() => vi.fn());
vi.mock('@attraccess/plugins-frontend-sdk', () => ({
  createPluginApiClient: (base: string) => ({
    request: (path: string, options: unknown) => request(base + path, options),
  }),
  hasPluginAuthPermission: (auth: { effectivePermissions?: string[] } | null, key: string) =>
    auth?.effectivePermissions?.includes(key) ?? false,
}));

// Lets every pending promise (including rejections) settle.
const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
const isGet = (options?: { method?: string }) => options?.method === undefined;

const connection = {
  name: '10.0.0.2:5000 -> 10.0.0.1:1883',
  clientId: 'sensor-1',
  user: 'dev',
  vhost: '/',
  peerHost: '10.0.0.2',
  peerPort: 5000,
  protocol: 'MQTT 3.1.1',
  state: 'running',
  ssl: false,
  connectedAt: 1700000000000,
  channels: 1,
  recvBytes: 2048,
  sendBytes: 10,
  recvRate: 1.5,
  sendRate: null,
};

const signIn = (...effectivePermissions: string[]) =>
  setRabbitmqAuthData({ authToken: '', user: {} as never, effectivePermissions });

beforeEach(() => {
  request.mockReset();
  signIn('rabbitmq.broker.read');
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  // Restores spies such as document.hidden even when a test fails before its own restore.
  vi.restoreAllMocks();
  useTranslationState.setState({ language: 'en' });
});

it('lists connections, shows an empty state and surfaces management errors', async () => {
  request.mockRejectedValueOnce(new Error('The configured MQTT server user lacks management privileges'));
  render(<RabbitmqConnectionsPanel mqttServerId={1} canManage={false} />);
  expect(await screen.findByText(/lacks management privileges/)).toBeTruthy();

  request.mockResolvedValueOnce({ mqttServerId: 1, total: 0, truncated: false, connections: [] });
  fireEvent.click(screen.getByRole('button', { name: 'Reload connections' }));
  expect(await screen.findByText('No clients are connected.')).toBeTruthy();

  request.mockResolvedValueOnce({ mqttServerId: 1, total: 1, truncated: false, connections: [connection] });
  fireEvent.click(screen.getByRole('button', { name: 'Reload connections' }));
  expect(await screen.findByText('sensor-1')).toBeTruthy();
  expect(screen.getByText('10.0.0.2:5000')).toBeTruthy();
  expect(screen.getByText('MQTT 3.1.1')).toBeTruthy();
});

it('hides force-close for view-only users', async () => {
  request.mockResolvedValue({ mqttServerId: 2, total: 1, truncated: false, connections: [connection] });
  render(<RabbitmqConnectionsPanel mqttServerId={2} canManage={false} />);
  await screen.findByText('sensor-1');
  expect(screen.queryByRole('button', { name: 'Actions for sensor-1' })).toBeNull();
});

it('confirms before closing a connection, sends the reason and refreshes the list afterwards', async () => {
  let closed = false;
  request.mockImplementation(async (_path: string, options?: { method?: string }) => {
    if (options?.method === 'DELETE') {
      closed = true;
      return undefined;
    }
    return { mqttServerId: 3, total: 1, truncated: false, connections: closed ? [] : [connection] };
  });
  render(<RabbitmqConnectionsPanel mqttServerId={3} canManage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for sensor-1' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Close connection' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(request.mock.calls.some(([, options]) => options?.method === 'DELETE')).toBe(false);
  fireEvent.change(within(dialog).getByLabelText('Reason (optional)'), { target: { value: 'maintenance' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close connection' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('/api/rabbitmq/connections/3', {
      method: 'DELETE',
      query: { name: connection.name, reason: 'maintenance' },
    }),
  );
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  // The list is loaded again after the close and shows the broker's new state.
  expect(await screen.findByText('No clients are connected.')).toBeTruthy();
  const calls = request.mock.calls.map(([, options]) => options);
  const deleteAt = calls.findIndex((options) => options?.method === 'DELETE');
  expect(calls.slice(deleteAt + 1).some(isGet)).toBe(true);
});

it('keeps the close dialog open and shows the error when closing fails', async () => {
  request.mockImplementation(async (_path: string, options?: { method?: string }) => {
    if (options?.method === 'DELETE') throw new Error('Broker refused');
    return { mqttServerId: 4, total: 1, truncated: false, connections: [connection] };
  });
  render(<RabbitmqConnectionsPanel mqttServerId={4} canManage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Actions for sensor-1' }));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Close connection' }));
  const dialog = await screen.findByRole('alertdialog');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close connection' }));
  expect(await within(dialog).findByText('Broker refused')).toBeTruthy();
  // The client may already be gone: the list behind the dialog is loaded again after the failed close.
  await waitFor(() => {
    const calls = request.mock.calls.map(([, options]) => options);
    const deleteAt = calls.findIndex((options) => options?.method === 'DELETE');
    expect(deleteAt).toBeGreaterThan(-1);
    expect(calls.slice(deleteAt + 1).some(isGet)).toBe(true);
  });
});

it('queues a reload requested while a load is in flight instead of dropping it', async () => {
  const pending: ((value: string) => void)[] = [];
  const fetcher = vi.fn(() => new Promise<string>((resolve) => pending.push(resolve)));
  const { result } = renderHook(() => usePolledResource(fetcher, 60_000, 'failed'));
  expect(fetcher).toHaveBeenCalledTimes(1);
  // Two reloads during the first load collapse into one follow-up load.
  void result.current.reload();
  void result.current.reload();
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () => pending[0]('before'));
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(2));
  await act(async () => pending[1]('after'));
  await waitFor(() => expect(result.current.data).toBe('after'));
  expect(result.current.loading).toBe(false);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

it('formats the connection total and the truncation notice for the language', async () => {
  useTranslationState.setState({ language: 'de' });
  request.mockResolvedValue({ mqttServerId: 7, total: 1234, truncated: true, connections: [connection] });
  render(<RabbitmqConnectionsPanel mqttServerId={7} canManage={false} />);
  expect(await screen.findByText('Die ersten 1 von 1.234 Verbindungen werden angezeigt.')).toBeTruthy();
  expect(screen.getByText('1.234')).toBeTruthy();
});

it('polls connections while visible, pauses while hidden and stops on unmount', async () => {
  vi.useFakeTimers();
  request.mockResolvedValue({ mqttServerId: 5, total: 0, truncated: false, connections: [] });
  const { unmount } = render(<RabbitmqConnectionsPanel mqttServerId={5} canManage={false} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(10_000);
  });
  expect(request).toHaveBeenCalledTimes(2);

  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
  expect(request).toHaveBeenCalledTimes(2);
  hidden.mockReturnValue(false);
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(request).toHaveBeenCalledTimes(3);

  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(request).toHaveBeenCalledTimes(3);
  hidden.mockRestore();
});

it('renders overview, nodes and queues and tolerates missing fields', async () => {
  request.mockResolvedValue({
    mqttServerId: 6,
    overview: {
      rabbitmqVersion: '3.13.0',
      erlangVersion: null,
      clusterName: 'rabbit@host',
      connections: 2,
      channels: null,
      queues: 1,
      consumers: null,
      messagesReady: 5,
      messagesUnacknowledged: null,
      publishRate: 1.5,
      deliverRate: null,
    },
    nodes: [
      {
        name: 'rabbit@host',
        running: true,
        memUsed: 1048576,
        memLimit: 4194304,
        memAlarm: true,
        diskFree: null,
        diskFreeLimit: null,
        diskFreeAlarm: null,
        fdUsed: 10,
        fdTotal: 100,
        socketsUsed: null,
        socketsTotal: null,
        uptime: 90_000_000,
      },
    ],
    queues: [
      {
        vhost: '/',
        name: 'mqtt-subscription-a',
        type: 'classic',
        state: 'running',
        messagesReady: 3,
        messagesUnacknowledged: 0,
        consumers: 1,
      },
    ],
    totalQueues: 1,
  });
  render(<RabbitmqStatsPanel mqttServerId={6} />);
  expect(await screen.findByText('3.13.0')).toBeTruthy();
  expect(screen.getByText('1.5 /s')).toBeTruthy();
  // The nodes table renders its rows after the overview; under CI load that can take a moment.
  expect(await screen.findByText('1.0 MiB / 4.0 MiB')).toBeTruthy();
  expect(screen.getByText('Alarm active')).toBeTruthy();
  expect(screen.getByText('1d 1h 0m')).toBeTruthy();
  expect(screen.getByText('mqtt-subscription-a')).toBeTruthy();
  expect(screen.getAllByText('—').length).toBeGreaterThan(0);

  cleanup();
  useTranslationState.setState({ language: 'de' });
  render(<RabbitmqStatsPanel mqttServerId={6} />);
  expect(await screen.findByText('1,5 /s')).toBeTruthy();
  // The nodes table renders its rows after the overview; under CI load that can take a moment.
  expect(await screen.findByText('1,0 MiB / 4,0 MiB')).toBeTruthy();
  expect(screen.getByText('Alarm aktiv')).toBeTruthy();
});

it('formats the queue truncation notice for the language', async () => {
  useTranslationState.setState({ language: 'de' });
  request.mockResolvedValue({
    mqttServerId: 8,
    overview: {},
    nodes: [],
    queues: [
      { vhost: '/', name: 'q', type: null, state: null, messagesReady: 0, messagesUnacknowledged: 0, consumers: 0 },
    ],
    totalQueues: 2500,
  });
  render(<RabbitmqStatsPanel mqttServerId={8} />);
  expect(await screen.findByText('Die ersten 1 von 2.500 Queues werden angezeigt.')).toBeTruthy();
  expect(screen.getByRole('heading', { level: 4, name: 'Knoten' })).toBeTruthy();
});

it('polls stats every 15 s and stops on unmount', async () => {
  vi.useFakeTimers();
  request.mockResolvedValue({ mqttServerId: 30, overview: {}, nodes: [], queues: [], totalQueues: 0 });
  const { unmount } = render(<RabbitmqStatsPanel mqttServerId={30} />);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
  expect(STATS_POLL_INTERVAL_MS).toBe(15_000);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenLastCalledWith('/api/rabbitmq/stats/30', undefined);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(14_999);
  });
  expect(request).toHaveBeenCalledTimes(1);
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1);
  });
  expect(request).toHaveBeenCalledTimes(2);

  unmount();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(60_000);
  });
  expect(request).toHaveBeenCalledTimes(2);
});

it('shows a stats error with the broker message', async () => {
  request.mockRejectedValue(new Error('Cannot reach the RabbitMQ management API'));
  render(<RabbitmqStatsPanel mqttServerId={7} />);
  expect(await screen.findByText('Cannot reach the RabbitMQ management API')).toBeTruthy();
});

it('fetches capabilities and fails closed', async () => {
  request.mockResolvedValueOnce({ canManage: true });
  const allowed = renderHook(() => useCapabilities());
  await waitFor(() => expect(allowed.result.current.canManage).toBe(true));
  expect(request).toHaveBeenCalledWith('/api/rabbitmq/capabilities', undefined);
  request.mockRejectedValueOnce(new Error('403'));
  const denied = renderHook(() => useCapabilities());
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  // Let the rejected request settle before checking that the hook stayed closed.
  await settle();
  expect(denied.result.current.canManage).toBe(false);
});

it('hides the user write actions without the manage tier', async () => {
  request.mockImplementation(async (path: string) => {
    if (path.includes('/detection/'))
      return { mqttServerId: 8, isRabbitMQ: true, reachable: true, authOk: true, error: null };
    return {
      mqttServerId: 8,
      users: [{ name: 'sensor', tags: [], permissions: [] }],
      vhosts: ['/'],
    };
  });
  render(<RabbitmqUserPanel mqttServerId={8} canManage={false} />);
  await screen.findByRole('row', { name: /sensor/ });
  expect(screen.queryByRole('button', { name: 'Add user' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Actions for sensor' })).toBeNull();
});

const slotRequest = (options: { isRabbitMQ: boolean; authOk: boolean; canManage: boolean }) => async (path: string) => {
  if (path.includes('/detection/'))
    return {
      mqttServerId: 20,
      reachable: true,
      error: null,
      checkedAt: 'x',
      managementApi: 'http://broker:15672',
      ...options,
    };
  if (path.includes('/capabilities')) return { canManage: options.canManage };
  if (path.includes('/settings/')) return { mqttServerId: 20, managementPort: null, defaultManagementPort: 15672 };
  if (path.includes('/connections/')) return { mqttServerId: 20, total: 0, truncated: false, connections: [] };
  if (path.includes('/stats/')) return { mqttServerId: 20, overview: {}, nodes: [], queues: [], totalQueues: 0 };
  return { mqttServerId: 20, users: [], vhosts: [] };
};

it('composes the detail slot per detection result and permission tier', async () => {
  request.mockImplementation(slotRequest({ isRabbitMQ: false, authOk: false, canManage: true }));
  render(<RabbitmqDetailSlot mqttServerId={20} />);
  // Without a detected broker the slot says so, and offers none of the broker panels.
  expect(await screen.findByText(/No RabbitMQ management API found at/)).toBeTruthy();
  expect(screen.queryByText('Connections')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Add user' })).toBeNull();
  cleanup();

  request.mockImplementation(slotRequest({ isRabbitMQ: true, authOk: false, canManage: true }));
  render(<RabbitmqDetailSlot mqttServerId={21} />);
  await screen.findByText('RabbitMQ');
  expect(screen.queryByText('Connections')).toBeNull();
  cleanup();

  request.mockImplementation(slotRequest({ isRabbitMQ: true, authOk: true, canManage: false }));
  render(<RabbitmqDetailSlot mqttServerId={22} />);
  expect(await screen.findByText('Connections')).toBeTruthy();
  expect(screen.getByText('Broker statistics')).toBeTruthy();
  cleanup();

  // The message explorer is a core feature, not part of the plugin, for every tier.
  request.mockImplementation(slotRequest({ isRabbitMQ: true, authOk: true, canManage: true }));
  render(<RabbitmqDetailSlot mqttServerId={23} />);
  expect(await screen.findByText('Connections')).toBeTruthy();
  expect(screen.queryByText('Message explorer')).toBeNull();
});

it('renders and requests nothing without rabbitmq.broker.read, even with the old core keys', async () => {
  request.mockImplementation(slotRequest({ isRabbitMQ: true, authOk: true, canManage: true }));
  // The host pushes the auth state through the plugin.
  new RabbitmqPlugin().onApiAuthStateChange({
    authToken: '',
    user: {} as never,
    effectivePermissions: ['resources.update', 'system.settings.manage'],
  });
  const slot = render(<RabbitmqDetailSlot mqttServerId={26} />);
  const badge = render(<RabbitmqListBadge mqttServerId={26} />);
  await settle();
  expect(slot.container.textContent).toBe('');
  expect(badge.container.textContent).toBe('');
  expect(request).not.toHaveBeenCalled();

  act(() => signIn('rabbitmq.broker.read'));
  expect(await screen.findAllByText('RabbitMQ')).not.toHaveLength(0);
  act(() => setRabbitmqAuthData(null));
  await settle();
  expect(screen.queryByText('RabbitMQ')).toBeNull();
});

it('remounts the panels when the slot switches servers', async () => {
  request.mockImplementation(async (path: string) => {
    const id = Number(path.split('/').pop());
    if (path.includes('/detection/')) return { mqttServerId: id, isRabbitMQ: true, reachable: true, authOk: true };
    if (path.includes('/capabilities')) return { canManage: false };
    if (path.includes('/settings/')) return { mqttServerId: id, managementPort: null, defaultManagementPort: 15672 };
    if (path.includes('/connections/')) return { mqttServerId: id, total: 0, truncated: false, connections: [] };
    if (path.includes('/stats/')) {
      // The second server's stats never arrive: nothing of the first may linger meanwhile.
      if (id === 25) return new Promise(() => undefined);
      return { mqttServerId: id, overview: { clusterName: 'cluster-24' }, nodes: [], queues: [], totalQueues: 0 };
    }
    return { mqttServerId: id, users: [], vhosts: [] };
  });
  // Both detections are cached before the switch, so the slot never renders empty in between.
  const second = renderHook(() => useDetection(25));
  await waitFor(() => expect(second.result.current.result?.isRabbitMQ).toBe(true));
  const { rerender } = render(<RabbitmqDetailSlot mqttServerId={24} />);
  expect(await screen.findByText('cluster-24')).toBeTruthy();
  rerender(<RabbitmqDetailSlot mqttServerId={25} />);
  expect(screen.queryByText('cluster-24')).toBeNull();
});

const failingDetection =
  (overrides: Record<string, unknown> = {}) =>
  async (path: string, options?: { method?: string; body?: unknown }) => {
    if (path.includes('/detection/'))
      return {
        mqttServerId: 30,
        isRabbitMQ: false,
        reachable: false,
        authOk: false,
        managementApi: 'http://broker.local:15672',
        error: 'Management connection refused. Check the management listener and port.',
        ...overrides,
      };
    if (path.includes('/capabilities')) return { canManage: true };
    if (path.includes('/settings/') && options?.method === 'PUT') {
      return { mqttServerId: 30, managementPort: (options.body as { managementPort: number }).managementPort };
    }
    if (path.includes('/settings/')) return { mqttServerId: 30, managementPort: null, defaultManagementPort: 15672 };
    return {};
  };

it('says which address it probed and why it failed when no broker is detected', async () => {
  request.mockImplementation(failingDetection());
  render(<RabbitmqDetailSlot mqttServerId={30} />);
  const reason = await screen.findByText(/No RabbitMQ management API found at/);
  expect(reason.textContent).toBe(
    'No RabbitMQ management API found at http://broker.local:15672: Management connection refused. Check the management listener and port.',
  );
  expect(screen.getByRole('link', { name: 'RabbitMQ plugin documentation' }).getAttribute('href')).toBe(
    'https://docs.attraccess.com/#/en/plugins/rabbitmq/overview',
  );
  expect(await screen.findByLabelText('Management port (optional)')).toBeTruthy();
  expect(
    screen.getByText(/Saved with its own “Save port” button, not with the Save button of the page\./),
  ).toBeTruthy();
});

it('says in German that no management API was found and links the German docs', async () => {
  useTranslationState.setState({ language: 'de' });
  request.mockImplementation(failingDetection());
  render(<RabbitmqDetailSlot mqttServerId={33} />);
  const reason = await screen.findByText(/Keine RabbitMQ-Management-API unter/);
  expect(reason.textContent).toBe(
    'Keine RabbitMQ-Management-API unter http://broker.local:15672 gefunden: Management connection refused. Check the management listener and port.',
  );
  expect(screen.getByRole('link', { name: 'Dokumentation des RabbitMQ-Plugins' }).getAttribute('href')).toBe(
    'https://docs.attraccess.com/#/de/plugins/rabbitmq/overview',
  );
});

it('probes again on "Detect again" and shows the detected broker afterwards', async () => {
  let detected = false;
  request.mockImplementation(async (path: string, options?: unknown) => {
    if (path.includes('/detection/') && (options as { query?: { refresh?: string } })?.query?.refresh === 'true') {
      detected = true;
    }
    if (path.includes('/detection/') && detected) {
      return { mqttServerId: 31, isRabbitMQ: true, reachable: true, authOk: false, managementApi: 'x', error: null };
    }
    return failingDetection()(path);
  });
  render(<RabbitmqDetailSlot mqttServerId={31} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Detect again' }));
  expect(await screen.findByText('Management API reachable')).toBeTruthy();
  expect(screen.queryByText(/No RabbitMQ management API found at/)).toBeNull();
});

it('saves the management port and probes again; refuses a port outside 1-65535', async () => {
  request.mockImplementation(failingDetection());
  render(<RabbitmqDetailSlot mqttServerId={30} />);
  const input = await screen.findByLabelText('Management port (optional)');
  await waitFor(() => expect((input as HTMLInputElement).disabled).toBe(false));

  fireEvent.change(input, { target: { value: '70000' } });
  expect(screen.getByRole('button', { name: 'Save port' }).hasAttribute('disabled')).toBe(true);

  fireEvent.change(input, { target: { value: '25672' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save port' }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('/api/rabbitmq/settings/30', {
      method: 'PUT',
      body: { managementPort: 25672 },
    }),
  );
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith('/api/rabbitmq/detection/30', { query: { refresh: 'true' } }),
  );
});

it('shows the management port read-only without the manage tier', async () => {
  request.mockImplementation(async (path: string, options?: unknown) =>
    path.includes('/capabilities') ? { canManage: false } : failingDetection()(path, options as never),
  );
  render(<RabbitmqDetailSlot mqttServerId={30} />);
  const input = (await screen.findByLabelText('Management port (optional)')) as HTMLInputElement;
  // Read-only, not disabled: the value stays readable and focusable.
  await waitFor(() => expect(input.value).toBe(''));
  await waitFor(() => expect(input.disabled).toBe(false));
  expect(input.readOnly).toBe(true);
  act(() => input.focus());
  expect(document.activeElement).toBe(input);
  expect(screen.queryByRole('button', { name: 'Save port' })).toBeNull();
  expect(screen.queryByText(/Save port/)).toBeNull();
});

it('shows a spinner while the first detection runs', async () => {
  request.mockImplementation(() => new Promise(() => undefined));
  render(<RabbitmqDetailSlot mqttServerId={32} />);
  expect(await screen.findByText('Looking for the RabbitMQ management API…')).toBeTruthy();
});
