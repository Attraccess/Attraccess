import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditMqttServerPage } from './EditMqttServerPage';

const server = {
  id: 4,
  name: 'Broker',
  host: 'mqtt.local',
  port: 1883,
  useTls: false,
  username: 'user',
};

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  test: vi.fn(),
  navigate: vi.fn(),
  status: undefined as unknown,
  loadFailed: false,
}));

vi.mock('@attraccess/react-query-client', () => ({
  useMqttServersGetAllKey: 'MqttServersGetAll',
  useMqttServersGetStatusKey: 'MqttServersGetStatus',
  useMqttServersGetOneById: () => ({
    data: mocks.loadFailed ? undefined : server,
    isLoading: false,
    isError: mocks.loadFailed,
  }),
  useMqttServersGetStatus: () => ({ data: mocks.status }),
  useMqttServersUpdateOne: () => ({ mutate: mocks.update, isPending: false }),
  useMqttServersTestConnection: () => ({ mutateAsync: mocks.test, isPending: false }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: vi.fn(), error: vi.fn() }),
}));
vi.mock('../../../hooks/useAuth', () => ({ useAuth: () => ({ hasPermission: () => false }) }));
vi.mock('./scada/ScadaFeedSection', () => ({ ScadaFeedSection: () => null }));
vi.mock('../explorer/MqttMessageExplorer', () => ({ MqttMessageExplorer: () => null }));
vi.mock('../../plugins/PluginSlot', () => ({ PluginSlot: () => <span data-testid="detail-slot" /> }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}));

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter initialEntries={['/devices/mqtt/servers/4']}>
        <Routes>
          <Route path="/devices/mqtt/servers/:serverId" element={<EditMqttServerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

describe('EditMqttServerPage', () => {
  beforeEach(() => {
    mocks.update.mockReset();
    mocks.test.mockReset().mockResolvedValue({ ok: true, failedStep: 'login', steps: [] });
    mocks.navigate.mockReset();
    mocks.status = {};
    mocks.loadFailed = false;
  });
  afterEach(cleanup);

  it('says so when the server cannot be loaded', () => {
    mocks.loadFailed = true;
    renderPage();
    expect(document.querySelector('[data-cy="edit-mqtt-server-page-not-found"]')).toHaveTextContent(
      'This MQTT server does not exist',
    );
  });

  it('shows the live status chip and the error in the header', () => {
    mocks.status = { '4': { state: 'error', since: '2026-12-20T10:00:00Z', lastError: 'ECONNREFUSED' } };
    renderPage();
    expect(document.querySelector('[data-cy="edit-mqtt-server-status-chip"]')).toHaveTextContent('Error');
    expect(screen.getByText('ECONNREFUSED')).toBeInTheDocument();
  });

  it('saves the host and name without surrounding spaces, as the test sends them', async () => {
    renderPage();
    const host = document.querySelector('[data-cy="edit-mqtt-server-form-host-input"]') as HTMLInputElement;
    await userEvent.clear(host);
    await userEvent.type(host, '  broker.local  ');
    await press('Save');
    expect(mocks.update.mock.calls[0][0].body).toMatchObject({ host: 'broker.local', name: 'Broker' });
  });

  it('keeps the saved password when none is typed, and clears it on request', async () => {
    renderPage();
    await press('Save');
    expect(mocks.update).toHaveBeenCalledTimes(1);
    expect(mocks.update.mock.calls[0][0]).toMatchObject({ path: { id: 4 } });
    expect(mocks.update.mock.calls[0][0].body).not.toHaveProperty('password');

    await userEvent.click(screen.getByRole('checkbox', { name: /Clear saved password/ }));
    await press('Save');
    expect(mocks.update.mock.calls[1][0].body.password).toBe('');
  });

  it('blocks saving and testing with an invalid port', async () => {
    renderPage();
    fireEvent.change(screen.getByLabelText('Port'), { target: { value: '70000' } });
    await press('Save');
    await press('Test connection');
    expect(mocks.update).not.toHaveBeenCalled();
    expect(mocks.test).not.toHaveBeenCalled();
    expect(screen.getByText('Enter a whole number from 1 to 65535.')).toBeInTheDocument();
  });

  it('tests the form values for the saved server and marks the result outdated after an edit', async () => {
    renderPage();
    await press('Test connection');
    await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
    expect(mocks.test.mock.calls[0][0].body).toMatchObject({ host: 'mqtt.local', port: 1883, serverId: 4 });
    expect(await screen.findByText('Connection works')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'other.local' } });
    expect(await screen.findByText(/settings changed after this test/)).toBeInTheDocument();
  });

  it('shows TLS fields only with TLS on and the advanced section collapsed', () => {
    renderPage();
    expect(screen.queryByLabelText('CA Certificate (Optional)')).toBeNull();
    expect(screen.queryByLabelText('Client ID (Optional)')).toBeNull();
    expect(screen.getByTestId('detail-slot')).toBeInTheDocument();
  });
});
