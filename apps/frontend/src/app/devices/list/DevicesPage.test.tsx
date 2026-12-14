import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@attraccess/react-query-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { DeviceDetailsPage } from '../details/DeviceDetailsPage';
import { DevicesPage } from './DevicesPage';

const state = vi.hoisted(() => ({ list: {} as object, one: {} as object, remove: vi.fn(), granted: true }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useDevicesGetAll: () => state.list,
  useDevicesGetOne: () => state.one,
  useDevicesGetFlows: () => ({ data: { flows: [] } }),
  useCustomDevicesDeleteOne: (_key: unknown, options: { onSuccess: () => void }) => ({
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

const notFound = new ApiError({} as never, { status: 404 } as never, 'Not Found');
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
  provider: 'custom',
  providerName: 'Own devices',
  id: 'd-1',
  name: 'Plug',
  type: 'plug',
  model: 'Maker 1',
  health: { state: 'reachable', reason: null, since: null },
  link: null,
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
  link: '/shelly',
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
          <Route path="/devices/:provider/:deviceId/details" element={<DeviceDetailsPage />} />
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
  state.remove.mockReset().mockResolvedValue(undefined);
  state.list = {
    data: {
      devices: [plug, lost],
      providers: [
        { key: 'custom', name: 'Own devices', status: 'ready', reason: null },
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
  show('/devices?provider=custom');
  expect(screen.queryByRole('row', { name: /Lamp/ })).toBeNull();
});

it('offers to edit own devices here and leads to the plugin for others', async () => {
  show();
  expect(await menuOf('Plug')).toEqual(['Open', 'Edit', 'Delete']);
  await userEvent.click(screen.getByRole('menuitem', { name: 'Edit' }));
  expect(screen.getByRole('status')).toHaveTextContent('/devices/custom/d-1/edit');
  cleanup();
  show();
  expect(await menuOf('Lamp')).toEqual(['Open', 'Go to Shelly']);
});

it('deletes an own device only after asking, with the flows that use it', async () => {
  show();
  await menuOf('Plug');
  await userEvent.click(screen.getByRole('menuitem', { name: 'Delete' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete Plug?' });
  expect(dialog).toHaveTextContent('No flow uses it.');
  expect(state.remove).not.toHaveBeenCalled();
  await userEvent.click(within(dialog).getByRole('button', { name: 'Delete device' }));
  await waitFor(() => expect(state.remove).toHaveBeenCalledWith({ path: { id: 'd-1' } }));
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

const part = {
  key: 'main',
  name: text('Hidden part name'),
  states: [
    { key: 'on', name: text('On'), type: 'boolean', reading: { ...reading, value: true } },
    { key: 'power', name: text('Power'), type: 'number', reading: { available: false, value: null, reason: 'stale' } },
  ],
  events: [{ key: 'press', name: text('Pressed') }],
  actions: [{ key: 'dim', name: text('Dim'), arguments: [{ key: 'level', name: text('Level') }] }],
};

it('shows everything a device offers, and the flows with their nodes', () => {
  const node = { id: 'n', type: 'x', label: null, parts: ['main'], state: null, event: null, action: 'dim' };
  state.one = {
    data: {
      ...plug,
      attention: [{ key: 'battery', severity: 'warning', text: text('Battery low'), link: '/shelly' }],
      health: { ...plug.health, since: '2026-12-01T10:00:00Z' },
      parts: [part, { ...part, key: 'second', name: text('Second socket'), events: [], actions: [] }],
      flows: [
        {
          ...plug.flows[1],
          nodes: [
            node,
            { ...node, id: 'm', action: 'gone' },
            { ...node, id: 'l', label: 'device', action: 'dim' },
            { ...node, id: 'x', label: 'Mine', action: null },
          ],
        },
      ],
    },
  };
  show('/devices/custom/d-1/details');
  expect(screen.queryByText('Hidden part name')).toBeNull();
  expect(screen.getByText('Second socket')).toBeInTheDocument();
  expect(screen.getAllByText(/Nothing was reported for too long/)).toHaveLength(2);
  expect(screen.getByText('Asks for: Level')).toBeInTheDocument();
  expect(screen.getByText('Battery low')).toBeInTheDocument();
  // Two nodes that use the same thing are one entry, which leads to the first.
  expect(screen.getByRole('link', { name: 'Dim' })).toHaveAttribute('href', '/resources/5/flows/2?node=n');
  expect(screen.getByRole('link', { name: 'gone' })).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Mine' })).toBeInTheDocument();
});

it('says that a device is gone, could not be loaded or offers nothing', async () => {
  state.one = { error: notFound };
  show('/devices/custom/d-1/details');
  expect(screen.getByText('This device does not exist')).toBeInTheDocument();
  cleanup();
  const refetch = vi.fn();
  state.one = { error: new Error('offline'), refetch };
  show('/devices/custom/d-1/details');
  expect(screen.getByText('The device could not be loaded')).toBeInTheDocument();
  await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
  expect(refetch).toHaveBeenCalled();
  cleanup();
  state.one = { data: { ...lost, missing: null, parts: [] }, error: new Error('offline') };
  show('/devices/shelly/s-1/details');
  expect(screen.getByText(/values are not current/)).toBeInTheDocument();
  expect(screen.getByText(/offers no states, events or actions/)).toBeInTheDocument();
  expect(screen.getByText(/set up in Shelly/)).toBeInTheDocument();
  expect(screen.getByText('No flow uses this device.')).toBeInTheDocument();
});
