import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HeroUIRouter } from '../../../test-utils/HeroUIRouter';
import { DevicesPage } from './DevicesPage';

const state = vi.hoisted(() => ({
  list: {} as object,
  remove: vi.fn(),
  granted: true,
}));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetAll: () => (typeof state.list === 'function' ? (state.list as () => object)() : state.list),
  useDevicesGetFlows: () => ({ data: { flows: [] } }),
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
  health: { state: 'reachable', reason: null, since: null },
  removable: true,
  renamable: true,
  attention: [],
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
        <HeroUIRouter>
          <Routes>
            <Route path="/devices" element={<DevicesPage />} />
            <Route path="/devices/:provider/:deviceId/*" element={null} />
            <Route path="/devices/new" element={<DevicesPage isPickerOpen />} />
            <Route path="*" element={null} />
          </Routes>
          <Location />
        </HeroUIRouter>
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

it('opens the device from a click anywhere in its row', async () => {
  show();
  const row = screen.getByRole('row', { name: /Plug/ });
  expect(row).toHaveClass('cursor-pointer');
  await userEvent.click(within(row).getAllByRole('gridcell')[1]);
  expect(screen.getByRole('status')).toHaveTextContent(/^\/devices\/mqtt\/d-1$/);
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
  expect(screen.getByRole('alert')).toHaveTextContent('The devices could not be read again');
  expect(screen.getByRole('row', { name: /Plug/ })).toBeInTheDocument();
});

it('names the provider of an HTTP or MQTT device in the language of the page', () => {
  state.list = { data: { devices: [plug], providers: [] }, isLoading: false };
  show();
  expect(within(screen.getByRole('row', { name: /Plug/ })).getByText('MQTT device')).toBeInTheDocument();
});

it('keeps the load error while a retry runs, also when it fails again', async () => {
  let fail: () => void = () => undefined;
  const load = vi.fn(() => new Promise<never>((_resolve, reject) => (fail = () => reject(new Error('offline')))));
  state.list = function useList() {
    return useQuery({ queryKey: ['devices'], queryFn: load, retry: false });
  };
  show();
  fail();
  const retry = await screen.findByRole('button', { name: 'Retry' });
  await userEvent.click(retry);
  await waitFor(() => expect(load).toHaveBeenCalledTimes(2));
  expect(screen.getByRole('button', { name: /Retry/ })).toHaveAttribute('data-pending', 'true');
  expect(screen.getByRole('alert')).toBeInTheDocument();
  fail();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Retry' })).not.toHaveAttribute('data-pending'));
  expect(screen.getByRole('alert')).toBeInTheDocument();
});
