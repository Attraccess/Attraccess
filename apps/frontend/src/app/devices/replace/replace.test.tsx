import { ApiError } from '@attraccess/react-query-client';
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
  /** What flows use besides the one value. */
  used: [] as unknown[],
  keep: vi.fn(),
  apply: vi.fn(),
  preview: vi.fn(),
  remove: vi.fn(),
  devices: [] as unknown[],
  hidden: { converted: 0, conflicts: 0 },
  own: {} as object,
  own404: false,
  ownFails: false,
  ownRefetch: vi.fn(),
  previewFails: false,
  /** What the server answers to the change, and what is left afterwards. */
  applied: undefined as { flows: unknown[]; left: unknown[] } | undefined,
  answer: undefined as unknown,
}));
const gone = () =>
  new ApiError(
    { method: 'GET', url: '/api/devices' },
    { body: {}, ok: false, status: 404, statusText: '', url: '/api/devices' },
    'Not Found',
  );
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
  useDevicesKeepBothDevices: (_key: unknown, options: { onSuccess(): void }) => ({
    mutate: (request: unknown) => {
      api.keep(request);
      options.onSuccess();
    },
    isPending: false,
    error: null,
  }),
  useDevicesGetOne: ({ path }: { path: { provider: string } }) => ({
    data:
      path.provider === 'mqtt' && (api.own404 || api.ownFails)
        ? undefined
        : path.provider === 'mqtt'
          ? { name: 'Old plug', missing: null, parts: [part], ...api.own }
          : { name: 'New plug', missing: null, parts: [part] },
    isLoading: false,
    error: path.provider !== 'mqtt' ? null : api.own404 ? gone() : api.ownFails ? new Error('no answer') : null,
    refetch: path.provider === 'mqtt' ? api.ownRefetch : vi.fn(),
  }),
  useDevicesGetAll: () => ({ data: { devices: api.devices }, isLoading: false, error: null, refetch: vi.fn() }),
  devicesMatchReplacement: async () => ({
    data: { used: [{ kind: 'states', key: 'watts', name: text('Watts'), unit: 'W' }, ...api.used] },
  }),
  devicesPreviewReplacement: async (options: unknown) => {
    api.preview(options);
    if (api.previewFails) throw new Error('no answer');
    return { data: { flows: api.flows, hidden: api.hidden } };
  },
  useDevicesApplyReplacement: (_key: unknown, options: { onSuccess(): unknown; onSettled(): void }) => ({
    mutate: (request: unknown) => {
      api.apply(request);
      if (!api.applied) return;
      api.answer = { flows: api.applied.flows, hidden: { converted: 0, conflicts: 0 } };
      api.flows = api.applied.left as typeof api.flows;
      void options.onSuccess();
      options.onSettled();
    },
    data: api.answer,
    reset: vi.fn(),
    isPending: false,
    error: null,
  }),
}));
vi.mock('../ui/useDeviceUis', () => ({ useDeviceUis: () => [{ ui: { provider: 'zigbee2mqtt' } }] }));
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
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MemoryRouter initialEntries={[at]}>
        <Routes>
          <Route path="/devices/mqtt/:deviceId/replace" element={element} />
          <Route path="*" element={<p>elsewhere</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

const zigbee = (id: string, name: string, more: object = {}) => ({
  provider: 'zigbee2mqtt',
  id,
  name,
  providerName: 'Zigbee2MQTT',
  missing: null,
  health: { state: 'reachable', reason: null, since: null },
  ...more,
});

beforeEach(() => {
  api.devices = [zigbee('0x1', 'New plug')];
  api.hidden = { converted: 0, conflicts: 0 };
  api.own = {};
  api.used = [];
  api.own404 = false;
  api.ownFails = false;
  api.previewFails = false;
  api.applied = undefined;
  api.answer = undefined;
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
  cleanup();
  // No page here replaces a device by one of another provider.
  api.duplicates = [{ ...entry, target: { ...entry.target, provider: 'tasmota' } }];
  expect(show(<MqttDuplicatesNotice />).container.textContent).toBe('');
});

it('lists duplicates, keeps both on request and leads to the replacement', () => {
  show(<DuplicatesPage />);
  expect(screen.getByText(/same topic zigbee2mqtt\/plug · used by 2 flows/)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Replace Old plug' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Keep both: Old plug' }));
  // The pressed button goes with its row.
  expect(document.activeElement).toBe(screen.getByRole('region', { name: 'Possible duplicates' }));
  expect(api.keep).toHaveBeenCalledWith({ path: { id: 'm1' }, body: { provider: 'zigbee2mqtt', deviceId: '0x1' } });
  cleanup();
  api.duplicates = [{ ...entry, keptBoth: true }];
  show(<DuplicatesPage />);
  expect(screen.getByText('Nothing is left to decide.')).toBeTruthy();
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
  // What was looked at is what is changed.
  const { path, body } = api.preview.mock.lastCall?.[0] as { path: object; body: object };
  expect(path).toEqual({ provider: 'mqtt', deviceId: 'm1' });
  expect(body).toMatchObject({
    to: { provider: 'zigbee2mqtt', deviceId: '0x1' },
    matches: { states: { watts: null } },
  });
  expect(api.apply).toHaveBeenCalledWith({ path, body });
});

it('sends the change once for a double click', async () => {
  show(<ReplaceMqttDevicePage />);
  const apply = await screen.findByRole('button', { name: 'Change 1 flow' });
  fireEvent.click(apply);
  fireEvent.click(apply);
  expect(api.apply).toHaveBeenCalledTimes(1);
});

it('starts over when another device is chosen', async () => {
  api.devices = [zigbee('0x1', 'New plug'), zigbee('0x2', 'Other plug')];
  show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 1 flow' });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('option', { name: /Other plug/ }));
  await waitFor(() => expect(api.preview.mock.lastCall?.[0]).toMatchObject({ body: { to: { deviceId: '0x2' } } }));
  fireEvent.click(screen.getByRole('option', { name: /New plug/ }));
  await screen.findByRole('button', { name: 'Change 1 flow' });
  expect((screen.getByRole('checkbox') as HTMLInputElement).checked).toBe(false);
});

it('offers devices that are there, the suggested one first, and searches a long list', async () => {
  api.devices = [
    ...Array.from({ length: 11 }, (_, i) => zigbee(`0x1${i}`, `Bulb ${i}`)),
    zigbee('0x9', 'Gone plug', { missing: 'provider_missing' }),
    zigbee('0x8', 'Idle plug', { health: { state: 'unknown', reason: 'disabled_in_zigbee2mqtt', since: null } }),
    zigbee('0x1', 'New plug'),
  ];
  show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 1 flow' });
  const names = () => screen.getAllByRole('option').map((option) => option.textContent);
  expect(names()[0]).toContain('New plug');
  expect(names().join()).not.toContain('Gone plug');
  expect(screen.getByRole('option', { name: /Idle plug/ }).textContent).toContain('disabled in Zigbee2MQTT');
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'idle' } });
  // The chosen one stays, because the flows below are about it.
  expect(names()).toHaveLength(2);
  expect(names()[0]).toContain('New plug');
});

it('asks again while a flow only waits for somebody else', async () => {
  api.flows = [flow(1, 'Saw', 'conflict', 'session_running')];
  show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 0 flows' });
  api.preview.mockClear();
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
  await waitFor(() => expect(api.preview).toHaveBeenCalled());
});

it('offers to delete the MQTT device once no flow uses it', async () => {
  api.flows = [];
  show(<ReplaceMqttDevicePage />);
  expect(await screen.findByText('No flow uses the MQTT device.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Delete MQTT device' }));
  expect(await screen.findByText('Sure?')).toBeTruthy();
});

it('offers the replacement on the page of an MQTT device only', () => {
  const device = { id: 'm1', name: 'Old plug', removable: false, picture: { images: [] } };
  const page = (provider: string, missing: string | null = null) =>
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <Routes>
            <Route path="/" element={<DeviceHeader device={{ ...device, provider, missing } as never} />} />
            <Route path="/devices/mqtt/m1/replace" element={<p>elsewhere</p>} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
  page('shelly');
  expect(screen.queryByRole('button', { name: 'Replace with Zigbee device' })).toBeNull();
  cleanup();
  // Flows can still name one that was deleted.
  page('mqtt', 'device_missing');
  expect(screen.queryByRole('button', { name: 'Replace with Zigbee device' })).toBeNull();
  cleanup();
  page('mqtt');
  fireEvent.click(screen.getByRole('button', { name: 'Replace with Zigbee device' }));
  expect(screen.getByText('elsewhere')).toBeTruthy();
});

it('sends what a person matches by hand, and nothing where nothing fits', async () => {
  const { container } = show(<ReplaceMqttDevicePage />);
  await screen.findByText('Match what your flows use');
  // The list of the field needs a real browser; its native select takes the choice as well.
  const choose = (name: string) => {
    const field = container.querySelector('select') as HTMLSelectElement;
    const option = [...field.options].find(({ textContent }) => textContent === name);
    fireEvent.change(field, { target: { value: option?.value } });
  };
  const states = (watts: unknown) =>
    waitFor(() => expect(api.preview.mock.lastCall?.[0]).toMatchObject({ body: { matches: { states: { watts } } } }));
  await states(null);
  choose('Power · W');
  await states({ part: 'main', key: 'power' });
  choose('No match');
  await states(null);
});

it('says that switching has to be confirmed from now on, where flows switch something', async () => {
  const hint = /confirm what they did/;
  const { unmount } = show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 1 flow' });
  expect(screen.queryByText(hint)).toBeNull();
  unmount();
  api.used = [{ kind: 'actions', key: 'start', name: text('Start') }];
  show(<ReplaceMqttDevicePage />);
  expect(await screen.findByText(hint)).toBeTruthy();
});

it('names a remedy only for the reason it helps with', async () => {
  const unit = /Where only the unit is missing/;
  const match = /Choose above what stands for it/;
  api.flows = [flow(1, 'Saw', 'conflict', 'state_differs')];
  const first = show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 0 flows' });
  expect([screen.queryByText(unit), screen.queryByText(match)]).toEqual([null, null]);
  first.unmount();
  api.flows = [flow(1, 'Saw', 'conflict', 'unit_differs'), flow(2, 'Lamp', 'conflict', 'message_differs')];
  show(<ReplaceMqttDevicePage />);
  expect(await screen.findByText(unit)).toBeTruthy();
  expect(screen.getByText(match)).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Check again' })).toBeTruthy();
});

it('says what was changed and offers no delete while flows still use the device', async () => {
  api.applied = { flows: [flow(1, 'Saw', 'converted')], left: [flow(2, 'Watchdog', 'conflict', 'state_differs')] };
  show(<ReplaceMqttDevicePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Change 1 flow' }));
  expect(await screen.findByText('1 flow changed. 1 still uses the MQTT device.')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Delete MQTT device' })).toHaveProperty('disabled', true);
  // Nothing is left to change or to cancel.
  expect(screen.queryByRole('button', { name: 'Change 0 flows' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Cancel' })).toBeNull();
  expect(screen.getByRole('button', { name: 'Done' })).toBeTruthy();
});

it('counts flows of resources the person may not see before it offers the delete', async () => {
  api.flows = [];
  api.hidden = { converted: 0, conflicts: 1 };
  show(<ReplaceMqttDevicePage />);
  await screen.findByRole('button', { name: 'Change 0 flows' });
  expect(screen.queryByRole('button', { name: 'Delete MQTT device' })).toBeNull();
  cleanup();
  api.hidden = { converted: 2, conflicts: 0 };
  show(<ReplaceMqttDevicePage />);
  expect(await screen.findByRole('button', { name: 'Change 2 flows' })).toBeTruthy();
});

it('moves to the outcome, and takes a device that is kept off the list', async () => {
  api.flows = [flow(1, 'Saw', 'convertible')];
  api.applied = { flows: [flow(1, 'Saw', 'converted')], left: [] };
  show(<ReplaceMqttDevicePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Change 1 flow' }));
  expect(await screen.findByText('1 flow changed. No flow uses the MQTT device any more.')).toBeTruthy();
  expect(document.activeElement).toBe(screen.getByRole('status'));
  fireEvent.click(screen.getByRole('button', { name: 'Keep it' }));
  expect(api.keep).toHaveBeenCalledWith({ path: { id: 'm1' }, body: { provider: 'zigbee2mqtt', deviceId: '0x1' } });
  expect(await screen.findByText('elsewhere')).toBeTruthy();
});

it('names the flows whose write failed', async () => {
  api.applied = { flows: [flow(1, 'Saw', 'conflict', 'failed')], left: [flow(1, 'Saw', 'convertible')] };
  show(<ReplaceMqttDevicePage />);
  fireEvent.click(await screen.findByRole('button', { name: 'Change 1 flow' }));
  expect(await screen.findByText('These flows could not be changed')).toBeTruthy();
  expect(screen.getByText(/why failed/)).toBeTruthy();
});

it('has a way on when the preview fails, and says when the MQTT device is gone', async () => {
  api.previewFails = true;
  show(<ReplaceMqttDevicePage />);
  const again = await screen.findByRole('button', { name: 'Try again' }, { timeout: 15_000 });
  api.previewFails = false;
  fireEvent.click(again);
  expect(await screen.findByRole('button', { name: 'Change 1 flow' })).toBeTruthy();
  cleanup();
  api.own404 = true;
  show(<ReplaceMqttDevicePage />);
  expect(screen.getByText('This MQTT device does not exist any more.')).toBeTruthy();
  cleanup();
  api.own404 = false;
  api.own = { missing: 'device_missing' };
  show(<ReplaceMqttDevicePage />);
  expect(screen.getByText('This MQTT device does not exist any more.')).toBeTruthy();
  cleanup();
  api.own = {};
  api.ownFails = true;
  show(<ReplaceMqttDevicePage />);
  fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(api.ownRefetch).toHaveBeenCalledOnce();
}, 30_000);
