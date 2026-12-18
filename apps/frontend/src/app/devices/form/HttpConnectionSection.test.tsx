import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, RouterProvider } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpDeviceDefinition } from '../custom/HttpDeviceDefinition';

const api = vi.hoisted(() => ({ device: {} as object, update: vi.fn() }));
vi.mock('@attraccess/react-query-client', async (original) => {
  const unused = () => ({ mutateAsync: vi.fn() });
  return {
    ...(await original<typeof import('@attraccess/react-query-client')>()),
    useMqttServersGetAll: () => ({ data: [] }),
    useHttpDevicesGetOneById: () => api.device,
    useMqttDevicesGetOneById: () => ({}),
    useHttpDevicesUpdateOne: () => ({ mutateAsync: api.update }),
    useHttpDevicesCreateOne: unused,
    useHttpDevicesTestConnection: unused,
    useHttpDevicesTestState: unused,
    useHttpDevicesTestAction: unused,
    useMqttDevicesCreateOne: unused,
    useMqttDevicesUpdateOne: unused,
    useMqttDevicesTestConnection: unused,
    useMqttDevicesTestState: unused,
    useMqttDevicesTestAction: unused,
    useDevicesGetFlows: () => ({ data: { flows: [] } }),
  };
});
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));

const connection = (id: string, baseUrl: string) => ({ id, baseUrl, login: { type: 'none' } });
const ON = { key: 'on', name: 'Is on', type: 'boolean', source: { connectionId: 'a', path: '/on' } };
const OPEN = { key: 'open', name: 'Open', request: { connectionId: 'a', method: 'POST', path: '/open' } };

function show(connections: object[], states: object[] = [ON], actions: object[] = [OPEN]) {
  api.device = {
    refetch: vi.fn(),
    data: {
      id: 'd-1',
      name: 'Box',
      updatedAt: '1',
      storedSecrets: [],
      definition: { connections, states, actions },
    },
  };
  const router = createMemoryRouter(
    [{ path: '*', element: <HttpDeviceDefinition deviceId="d-1" onSaved={() => undefined} /> }],
    { initialEntries: ['/devices/http/d-1/settings'] },
  );
  render(
    <QueryClientProvider client={new QueryClient()}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
}

const field = (path: string) => document.querySelector(`[data-cy="device-field-${path}"]`);
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));

beforeEach(() => {
  vi.clearAllMocks();
  api.update.mockResolvedValue({ id: 'd-1' });
});
afterEach(cleanup);

describe('an HTTP device with two addresses', () => {
  beforeEach(() => show([connection('a', 'http://box-a'), connection('b', 'http://box-b')]));

  it('shows both addresses, each with its own fields and test', async () => {
    await press('http://box-a');
    await press('http://box-b');
    expect(field('connections.0.baseUrl')).toHaveValue('http://box-a');
    expect(field('connections.1.baseUrl')).toHaveValue('http://box-b');
    expect(screen.getAllByRole('button', { name: 'Test connection' })).toHaveLength(2);
  });

  it('lets states and actions choose their address', async () => {
    await press('Is on');
    await press('Open');
    expect(field('states.0.source.connectionId')).not.toBeNull();
    expect(field('actions.0.request.connectionId')).not.toBeNull();
  });

  it('removes only an address that nothing uses, and keeps both on save', async () => {
    expect(screen.queryByRole('button', { name: 'Remove address http://box-a' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove address http://box-b' })).toBeInTheDocument();
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].body.definition.connections).toMatchObject([
      { id: 'a', baseUrl: 'http://box-a' },
      { id: 'b', baseUrl: 'http://box-b' },
    ]);

    await press('Remove address http://box-b');
    expect(field('connections.0.baseUrl')).toHaveValue('http://box-a');
    expect(field('connections.1.baseUrl')).toBeNull();
  });
});

const choose = async (path: string, option: string) => {
  await userEvent.click((field(path) as HTMLElement).querySelector('button') as HTMLElement);
  await userEvent.click(await screen.findByRole('option', { name: option }));
};

describe('an HTTP device with one address', () => {
  it('shows the address as it is, and lets a request choose between it and a full address', async () => {
    show([connection('a', 'http://box-a')]);
    expect(field('connections.0.baseUrl')).toHaveValue('http://box-a');
    await press('Is on');
    await press('Open');
    expect(field('states.0.source.path')).not.toBeNull();
    expect(field('actions.0.request.connectionId')).not.toBeNull();
    await choose('states.0.source.connectionId', 'Without a connection (full address)');
    expect(screen.getByRole('textbox', { name: 'Full address' })).toBeInTheDocument();
    await choose('states.0.source.connectionId', 'http://box-a');
    await press('Save');
    await waitFor(() => expect(api.update).toHaveBeenCalled());
    expect(api.update.mock.calls[0][0].body.definition.states[0].source).toMatchObject({ connectionId: 'a' });
  });

  it('offers another address, and then the choice', async () => {
    show([connection('a', 'http://box-a')]);
    await press('Is on');
    await press('Add another address');
    expect(field('connections.1.baseUrl')).toHaveValue('');
    expect(field('states.0.source.connectionId')).not.toBeNull();
  });

  it('keeps a request of a device moved over from flows at its full address', async () => {
    const full = { ...OPEN, request: { connectionId: null, method: 'POST', path: 'http://other/open' } };
    show([connection('a', 'http://box-a')], [ON], [full]);
    await press('Open');
    expect(
      within(field('actions.0.request.connectionId') as HTMLElement).getByText(/full address/, {
        selector: '[data-slot="select-value"]',
      }),
    ).toBeVisible();
    expect(field('actions.0.request.path')).toHaveValue('http://other/open');
  });

  it('removes the address when nothing goes to it, and sets up a new one that can be removed again', async () => {
    show([connection('a', 'http://box-a')], [], []);
    await press('Remove address http://box-a');
    expect(field('connections.0.baseUrl')).toBeNull();
    await press('Set up the address');
    expect(field('connections.0.baseUrl')).toHaveValue('');
    await press('Remove address Address 1');
    expect(field('connections.0.baseUrl')).toBeNull();
  });

  it('keeps the address while a state or action goes to it', () => {
    show([connection('a', 'http://box-a')]);
    expect(screen.queryByRole('button', { name: /Remove address/ })).toBeNull();
  });
});

describe('an HTTP device without an address', () => {
  it('has requests to full addresses only, without a choice', async () => {
    show([], [{ ...ON, source: { connectionId: null, path: 'http://box/on' } }], []);
    await press('Is on');
    expect(field('states.0.source.connectionId')).toBeNull();
    expect(field('states.0.source.path')).toHaveValue('http://box/on');
  });
});
