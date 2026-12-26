import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DeviceHeader } from '../details/DeviceHeader';
import { DuplicatesPage } from './DuplicatesPage';
import { MqttDuplicatesNotice } from './MqttDuplicatesNotice';
import { ReplaceMqttDevicePage } from './ReplaceMqttDevicePage';

const api = vi.hoisted(() => ({
  duplicates: [] as unknown[],
  flows: [] as { status: string }[],
  keep: vi.fn(),
  apply: vi.fn(),
  preview: vi.fn(),
  remove: vi.fn(),
}));
const text = (en: string) => ({ en, de: en });
const flow = (flowId: number, name: string, status: string, code?: string) => ({
  flowId,
  name,
  status,
  enabled: true,
  stopped: false,
  scope: 'global',
  resourceId: null,
  resourceName: null,
  conflicts: code ? [{ nodeId: 'n', nodeType: 'input.device.health-changed', code, text: text(`why ${code}`) }] : [],
});
const part = {
  key: 'main',
  name: text('Main'),
  states: [{ key: 'power', name: text('Power'), type: 'number', unit: 'W' }],
  events: [],
  actions: [],
};

vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetMqttReplacements: () => ({ data: api.duplicates, isLoading: false }),
  useDevicesKeepBothDevices: () => ({ mutate: api.keep, isPending: false, error: null }),
  useDevicesGetOne: ({ path }: { path: { provider: string } }) => ({
    data: { name: path.provider === 'mqtt' ? 'Old plug' : 'New plug', parts: [part] },
    isLoading: false,
    error: null,
  }),
  useDevicesGetAll: () => ({
    data: { devices: [{ provider: 'zigbee2mqtt', id: '0x1', name: 'New plug', providerName: 'Zigbee2MQTT' }] },
    isLoading: false,
  }),
  devicesMatchReplacement: async () => ({
    data: { used: [{ kind: 'states', key: 'watts', name: text('Watts'), unit: 'W' }] },
  }),
  devicesPreviewReplacement: async (options: unknown) => {
    api.preview(options);
    return { data: { flows: api.flows, hidden: { converted: 0, conflicts: 0 } } };
  },
  useDevicesApplyReplacement: () => ({ mutate: api.apply, reset: vi.fn(), isPending: false, error: null }),
}));
vi.mock('../shared/useProviderName', () => ({ useProviderName: () => () => 'MQTT' }));
vi.mock('../shared/useRefreshDevices', () => ({ useRefreshDevices: () => vi.fn() }));
vi.mock('../shared/useDeleteDevice', () => ({
  useDeleteDevice: () => ({ remove: api.remove, confirmFor: () => ({ title: 'Delete?', message: 'Sure?' }) }),
}));

const entry = {
  id: 'm1',
  name: 'Old plug',
  target: { provider: 'zigbee2mqtt', deviceId: '0x1', name: 'New plug', providerName: 'Zigbee2MQTT' },
  topic: 'zigbee2mqtt/plug',
  flows: 2,
  keptBoth: false,
};
const show = (element: React.ReactNode, at = '/devices/mqtt/m1/replace') =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/devices/mqtt/:deviceId/replace" element={element} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.duplicates = [entry];
  api.flows = [flow(1, 'Saw', 'convertible'), flow(2, 'Watchdog', 'conflict', 'connection_loss')];
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('counts the duplicates somebody still has to decide on', () => {
  show(<MqttDuplicatesNotice />);
  expect(screen.getByText('1 MQTT device looks like a Zigbee device you have now')).toBeTruthy();
  cleanup();
  api.duplicates = [{ ...entry, keptBoth: true }];
  expect(show(<MqttDuplicatesNotice />).container.textContent).toBe('');
});

it('lists duplicates, keeps both on request and leads to the replacement', () => {
  show(<DuplicatesPage />);
  expect(screen.getByText(/same topic zigbee2mqtt\/plug · used by 2 flows/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Keep both' }));
  expect(api.keep).toHaveBeenCalledWith({ path: { id: 'm1' }, body: { provider: 'zigbee2mqtt', deviceId: '0x1' } });
  cleanup();
  api.duplicates = [];
  show(<DuplicatesPage />);
  expect(screen.getByText('No MQTT device looks like a Zigbee device.')).toBeTruthy();
});

it('previews the suggested device and drops the ignored loss only when ticked', async () => {
  show(<ReplaceMqttDevicePage />);
  const apply = await screen.findByRole('button', { name: 'Change 1 flow' });
  expect(screen.getByText('Suggested: same topic')).toBeTruthy();
  expect(screen.getByText('Match what your flows use')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Delete MQTT device' })).toBeNull();
  expect(api.preview.mock.lastCall?.[0]).toMatchObject({ body: { dropIgnoreConnectionLoss: false } });
  fireEvent.click(screen.getByRole('checkbox'));
  await waitFor(() =>
    expect(api.preview.mock.lastCall?.[0]).toMatchObject({ body: { dropIgnoreConnectionLoss: true } }),
  );
  fireEvent.click(apply);
  await screen.findByRole('button', { name: 'Change 1 flow' });
  fireEvent.click(screen.getByRole('button', { name: 'Change 1 flow' }));
  expect(api.apply).toHaveBeenCalledWith(expect.objectContaining({ path: { provider: 'mqtt', deviceId: 'm1' } }));
});

it('offers to delete the MQTT device once no flow uses it', async () => {
  api.flows = [];
  show(<ReplaceMqttDevicePage />);
  expect(await screen.findByText('No flow uses the MQTT device any more.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete MQTT device' }));
  expect(await screen.findByText('Sure?')).toBeTruthy();
});

it('offers the replacement on the page of an MQTT device only', () => {
  const device = { id: 'm1', name: 'Old plug', removable: false, missing: null, picture: { images: [] } };
  const page = (provider: string) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<DeviceHeader device={{ ...device, provider } as never} />} />
            <Route path="/devices/mqtt/m1/replace" element={<p>elsewhere</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  page('shelly');
  expect(screen.queryByRole('button', { name: 'Replace with Zigbee device' })).toBeNull();
  cleanup();
  page('mqtt');
  fireEvent.click(screen.getByRole('button', { name: 'Replace with Zigbee device' }));
  expect(screen.getByText('elsewhere')).toBeTruthy();
});
