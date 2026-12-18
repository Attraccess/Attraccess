import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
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

const connection = (id: string, baseUrl: string) => ({ id, kind: 'http', baseUrl, login: { type: 'none' } });

function show(connections: object[]) {
  api.device = {
    refetch: vi.fn(),
    data: {
      id: 'd-1',
      kind: 'http',
      name: 'Box',
      updatedAt: '1',
      storedSecrets: [],
      definition: {
        connections,
        states: [
          { key: 'on', name: 'Is on', type: 'boolean', source: { kind: 'http', connectionId: 'a', path: '/on' } },
        ],
        actions: [
          { key: 'open', name: 'Open', request: { kind: 'http', connectionId: 'a', method: 'POST', path: '/open' } },
        ],
      },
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

describe('an HTTP device with one address', () => {
  beforeEach(() => show([connection('a', 'http://box-a')]));

  it('shows the address as it is, and no choice of address', async () => {
    expect(field('connections.0.baseUrl')).toHaveValue('http://box-a');
    await press('Is on');
    await press('Open');
    expect(field('states.0.source.path')).not.toBeNull();
    expect(field('states.0.source.connectionId')).toBeNull();
    expect(field('actions.0.request.connectionId')).toBeNull();
  });

  it('offers another address, and then the choice', async () => {
    await press('Is on');
    await press('Add another address');
    expect(field('connections.1.baseUrl')).toHaveValue('');
    expect(field('states.0.source.connectionId')).not.toBeNull();
  });
});
