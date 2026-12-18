import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WithMqttServers } from './WithMqttServers';

const state = vi.hoisted(() => ({ servers: [] as object[], permissions: [] as string[] }));
vi.mock('@attraccess/react-query-client', async (original) => ({
  ...(await original<typeof import('@attraccess/react-query-client')>()),
  useMqttServersGetAll: () => ({ data: state.servers }),
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => state.permissions.includes(permission) }),
}));

function show() {
  render(
    <MemoryRouter>
      <WithMqttServers>{(items) => <p>{items.map(({ label }) => label).join(', ')}</p>}</WithMqttServers>
    </MemoryRouter>,
  );
}

afterEach(cleanup);

describe('without an MQTT server', () => {
  it('says why one is needed, and leads to the servers whoever may open them', () => {
    state.servers = [];
    state.permissions = ['resources.update'];
    show();
    expect(
      screen.getByText(/An MQTT device talks over one of your MQTT servers, and there is none yet\./),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add an MQTT server' })).toHaveAttribute('href', '/devices/mqtt/servers');
  });

  it('shows no link to a page that cannot be opened', () => {
    state.servers = [];
    state.permissions = [];
    show();
    expect(screen.getByText(/there is none yet/)).toBeInTheDocument();
    expect(screen.queryByRole('link')).toBeNull();
  });
});

it('offers the servers there are', () => {
  state.servers = [
    { id: 1, name: 'Broker' },
    { id: 2, name: 'Garage' },
  ];
  show();
  expect(screen.getByText('Broker, Garage')).toBeInTheDocument();
});
