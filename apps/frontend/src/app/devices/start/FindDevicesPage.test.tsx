import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FindDevicesPage } from './FindDevicesPage';

const api = vi.hoisted(() => ({ servers: [] as object[], answer: {} as object, discover: vi.fn(), create: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useMqttServersGetAll: () => ({ data: api.servers }),
  useCustomDevicesDiscover: () => ({ mutate: api.discover, ...api.answer }),
  useCustomDevicesCreateOne: () => ({ mutateAsync: api.create }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const found = (name: string, patch: object = {}) => ({
  discoveryId: name,
  name,
  model: 'Maker',
  definition: { states: [{}], events: [], actions: [{}, {}] },
  unsupported: [],
  notes: [],
  alreadyAdded: [],
  ...patch,
});
const show = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <FindDevicesPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.servers = [{ id: 3, name: 'Broker' }];
  api.answer = {};
  api.discover.mockReset();
  api.create.mockReset();
});
afterEach(cleanup);

it('searches on the chosen server', async () => {
  show();
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
  await userEvent.click(document.querySelector('[data-cy="device-server-select"] button') as HTMLElement);
  await userEvent.click(await screen.findByRole('option', { name: 'Broker' }));
  await userEvent.click(screen.getByRole('button', { name: 'Search' }));
  expect(api.discover).toHaveBeenCalledWith({ body: { serverId: 3, prefix: 'homeassistant', language: 'en' } });
  await userEvent.type(screen.getByRole('textbox', { name: 'Topic prefix' }), '/#');
  expect(screen.getByText(/Enter a topic without \+ and #/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Search' })).toBeDisabled();
});

it('adds the chosen devices and says which could not be added', async () => {
  const text = (en: string) => ({ en, de: en });
  const devices = [
    found('Plug', { notes: [text('Works a little differently')] }),
    found('Lamp'),
    found('Camera', {
      definition: null,
      unsupported: [{ name: 'Picture', component: 'camera', reason: text('No pictures') }],
      alreadyAdded: [{ id: 'old', name: 'Old camera' }],
    }),
  ];
  api.answer = { data: { devices, reason: null }, submittedAt: 1 };
  api.create.mockImplementation(async ({ body }: { body: { name: string } }) => {
    if (body.name === 'Lamp') throw new Error('offline');
    return { id: 'new' };
  });
  show();
  expect(screen.getByText('3 devices found')).toBeInTheDocument();
  expect(screen.getByText('Works a little differently')).toBeInTheDocument();
  expect(screen.getByText('Nothing of this device is supported.')).toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Old camera' })).toHaveAttribute('href', '/devices/custom/old/details');
  expect(screen.queryByRole('checkbox', { name: 'Add Camera' })).toBeNull();

  await userEvent.click(screen.getByRole('checkbox', { name: 'Add Plug' }));
  await userEvent.click(screen.getByRole('checkbox', { name: 'Add Lamp' }));
  await userEvent.click(screen.getByRole('button', { name: 'Add 2 devices' }));
  expect(await screen.findByText('Lamp: offline')).toBeInTheDocument();
  await waitFor(() =>
    expect(screen.getByRole('link', { name: 'Plug' })).toHaveAttribute('href', '/devices/custom/new/details'),
  );
  // What failed stays chosen for another try.
  expect(screen.getByRole('button', { name: 'Add 1 device' })).toBeInTheDocument();
});

it('says why there is nothing to choose from', () => {
  api.servers = [];
  show();
  expect(screen.getByRole('link', { name: 'Add an MQTT server' })).toBeInTheDocument();
  cleanup();
  api.answer = { data: { devices: [], reason: 'broker_disconnected' } };
  show();
  expect(screen.getByText(/The MQTT server is not connected/)).toBeInTheDocument();
  cleanup();
  api.answer = { data: { devices: [], reason: null } };
  show();
  expect(screen.getByText('No devices were found')).toBeInTheDocument();
  cleanup();
  api.answer = { error: new Error('offline') };
  show();
  expect(screen.getByText('offline')).toBeInTheDocument();
});
