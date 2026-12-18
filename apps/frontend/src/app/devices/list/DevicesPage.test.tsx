import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DevicesPage } from './DevicesPage';

const state = vi.hoisted(() => ({
  list: {} as object,
  remove: vi.fn(),
  granted: true,
  splits: [] as object[],
  dismiss: vi.fn(),
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetAll: () => state.list,
  useDevicesGetFlows: () => ({ data: { flows: [] } }),
  useDevicesGetSplitNotice: () => ({ data: { splits: state.splits } }),
  useDevicesDismissSplitNotice: () => ({ mutate: state.dismiss, isPending: false }),
  useDevicesDeleteOne: (_key: unknown, options: { onSuccess: () => void }) => ({
    mutateAsync: async (variables: object) => {
      await state.remove(variables);
      options.onSuccess();
    },
  }),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => state.granted }) }));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const text = (en: string) => ({ en, de: en });
const reading = { available: true, value: 5, reason: null, lastKnown: null };
const value = (name: string) => ({
  part: 'main',
  partName: text('Plug'),
  state: name,
  name: text(name),
  type: 'number',
  unit: 'W',
  options: [],
  reading,
});
const plug = {
  provider: 'mqtt',
  providerName: 'MQTT device',
  id: 'd-1',
  name: 'Plug',
  type: 'plug',
  model: 'Maker 1',
  health: { state: 'reachable', reason: null, since: null },
  removable: true,
  renamable: true,
  attention: [],
  custom: true,
  missing: null,
  flows: [1, 2, 3].map((id) => ({ id, name: `Flow ${id}`, enabled: id > 1, resourceId: 5, resourceName: 'Laser' })),
  values: ['Power', 'Current', 'Voltage', 'Energy'].map(value),
};
const lost = {
  ...plug,
  provider: 'shelly',
  providerName: 'Shelly',
  id: 's-1',
  name: 'Lamp',
  type: 'light',
  custom: false,
  missing: 'device_missing',
  removable: false,
  renamable: false,
  flows: [],
  values: [],
};

function Location() {
  const { pathname, search } = useLocation();
  return <output>{pathname + search}</output>;
}
function show(path = '/devices') {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/devices" element={<DevicesPage />} />
          <Route path="/devices/:provider/:deviceId/*" element={null} />
          <Route path="/devices/new" element={<DevicesPage isPickerOpen />} />
          <Route path="*" element={null} />
        </Routes>
        <Location />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}
const menuOf = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: `Actions for ${name}` }));
  return (await screen.findAllByRole('menuitem')).map((item) => item.textContent);
};

beforeEach(() => {
  state.granted = true;
  state.splits = [];
  state.dismiss.mockReset();
  state.remove.mockReset().mockResolvedValue(undefined);
  state.list = {
    data: {
      devices: [plug, lost],
      providers: [
        { key: 'mqtt', name: 'MQTT device', status: 'ready', reason: null },
        { key: 'matter', name: 'Matter', status: 'not_answering', reason: text('The sidecar is down.') },
      ],
    },
  };
});
afterEach(cleanup);

it('shows each device with its values, flows and status, and why devices of a plugin are missing', () => {
  show();
  const row = screen.getByRole('row', { name: /Plug/ });
  expect(row).toHaveTextContent('Reachable');
  expect(row).toHaveTextContent('Power: 5 W');
  expect(row).toHaveTextContent('and 1 more');
  expect(within(row).getByRole('link', { name: 'Flow 1 (Laser)' })).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /Lamp/ })).toHaveTextContent('This device no longer exists');
  expect(screen.getByText(/Matter does not answer. The sidecar is down./)).toBeInTheDocument();
});

it('filters by status and origin from the URL', () => {
  show('/devices?health=missing');
  expect(screen.queryByRole('row', { name: /Plug/ })).toBeNull();
  expect(screen.getByRole('row', { name: /Lamp/ })).toBeInTheDocument();
  cleanup();
  show('/devices?provider=mqtt');
  expect(screen.queryByRole('row', { name: /Lamp/ })).toBeNull();
});

it('offers Open, Edit and, when the provider allows it, Delete', async () => {
  show();
  expect(await menuOf('Plug')).toEqual(['Open', 'Edit', 'Delete']);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(screen.getByRole('status')).toHaveTextContent('/devices/mqtt/d-1/settings');
  cleanup();
  show();
  // A device that is gone has nothing to open settings of or to delete.
  expect(await menuOf('Lamp')).toEqual(['Open']);
});

it('opens the device when its row is pressed', async () => {
  show();
  await userEvent.click(screen.getByRole('row', { name: /Plug/ }));
  expect(screen.getByRole('status')).toHaveTextContent('/devices/mqtt/d-1');
});

it('has one Add device button, which opens the picker with the options of the plugins', async () => {
  show();
  expect(screen.queryByRole('button', { name: 'Find devices' })).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: 'Add device' }));
  expect(screen.getByRole('status')).toHaveTextContent('/devices/new');
});

it('deletes an own device only after asking, with the flows that use it', async () => {
  show();
  await menuOf('Plug');
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Plug?' });
  expect(dialog).toHaveTextContent('No flow uses it.');
  expect(state.remove).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete device' }));
  await waitFor(() => expect(state.remove).toHaveBeenCalledWith({ path: { provider: 'mqtt', deviceId: 'd-1' } }));
});

it('says when the devices could not be loaded', () => {
  state.list = { error: new Error('offline'), refetch: vi.fn() };
  show();
  expect(screen.getByText('The devices could not be loaded')).toBeInTheDocument();
  cleanup();
  state.list = { data: { devices: [plug], providers: [] }, error: new Error('offline'), refetch: vi.fn() };
  show();
  expect(screen.getByText(/The devices could not be read again/)).toBeInTheDocument();
  expect(screen.getByRole('row', { name: /Plug/ })).toBeInTheDocument();
});

it('names the provider of an HTTP or MQTT device in the language of the page', () => {
  state.list = { data: { devices: [plug], providers: [] }, isLoading: false };
  show();
  expect(within(screen.getByRole('row', { name: /Plug/ })).getByText('MQTT device')).toBeInTheDocument();
});

it('lists the devices that were split and goes away when dismissed', async () => {
  state.list = { data: { devices: [plug], providers: [] }, isLoading: false };
  state.splits = [
    { name: 'Boiler', httpDeviceId: 'h-1', mqttDeviceId: 'm-1', otherMqttDeviceIds: [], unresolvedNodes: 2 },
  ];
  show();
  const item = screen.getByRole('link', { name: 'Boiler (HTTP)' }).closest('li') as HTMLElement;
  expect(item).toHaveTextContent(
    'Boiler used HTTP and MQTT and was split into Boiler (HTTP) and Boiler (MQTT). Check its flows. ' +
      '2 flow nodes could not be assigned to one of them and stayed with the device that kept the old ID.',
  );
  expect(screen.getByRole('link', { name: 'Boiler (HTTP)' })).toHaveAttribute('href', '/devices/http/h-1');
  expect(screen.getByRole('link', { name: 'Boiler (MQTT)' })).toHaveAttribute('href', '/devices/mqtt/m-1');
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(state.dismiss).toHaveBeenCalled();
});

it('says that the device used several servers, and names the halves as they are called', async () => {
  state.list = {
    data: {
      devices: [
        { ...plug, provider: 'mqtt', id: 'm-1', name: 'Twin (MQTT Broker A)' },
        { ...plug, provider: 'mqtt', id: 'm-2', name: 'Twin (MQTT Broker B)' },
      ],
      providers: [],
    },
    isLoading: false,
  };
  state.splits = [{ name: 'Twin', httpDeviceId: null, mqttDeviceId: 'm-1', otherMqttDeviceIds: ['m-2'] }];
  show();
  const notices = document.querySelector('[data-cy="device-split-notice"]') as HTMLElement;
  const item = within(notices).getByRole('listitem');
  expect(item).toHaveTextContent(
    'Twin used several MQTT servers and was split into Twin (MQTT Broker A) and Twin (MQTT Broker B). Check its flows.',
  );
  const notice = within(item);
  expect(notice.getByRole('link', { name: 'Twin (MQTT Broker A)' })).toHaveAttribute('href', '/devices/mqtt/m-1');
  expect(notice.getByRole('link', { name: 'Twin (MQTT Broker B)' })).toHaveAttribute('href', '/devices/mqtt/m-2');
});

it('counts one flow node that stayed in the singular', () => {
  state.list = { data: { devices: [], providers: [] }, isLoading: false };
  state.splits = [
    { name: 'Boiler', httpDeviceId: 'h-1', mqttDeviceId: 'm-1', otherMqttDeviceIds: [], unresolvedNodes: 1 },
  ];
  show();
  expect(screen.getByText(/1 flow node could not be assigned/)).toBeInTheDocument();
});
