import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CreateMqttServerPage } from './CreateMqttServerPage';

const mocks = vi.hoisted(() => ({
  test: vi.fn(),
  create: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  navigate: vi.fn(),
  createOptions: undefined as undefined | { onSuccess: (server: { id: number }) => void },
}));

vi.mock('@attraccess/react-query-client', () => ({
  useMqttServersGetAllKey: 'MqttServersGetAll',
  useMqttServersTestConnection: () => ({ mutateAsync: mocks.test, isPending: false }),
  useMqttServersCreateOne: (_key: unknown, options: { onSuccess: (server: { id: number }) => void }) => {
    mocks.createOptions = options;
    return { mutate: mocks.create, isPending: false };
  },
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: mocks.success, error: mocks.error }),
}));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}));

const passing = {
  ok: true,
  failedStep: 'login',
  steps: [{ step: 'dns', status: 'ok', durationMs: 1, message: 'Resolved' }],
};
const failing = {
  ok: false,
  failedStep: 'tcp',
  steps: [{ step: 'tcp', status: 'failed', durationMs: 5, message: 'ECONNREFUSED' }],
};

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <CreateMqttServerPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));

async function fillAddress(name = 'Broker', host = 'mqtt.local', port = '1883') {
  fireEvent.change(screen.getByLabelText('Name'), { target: { value: name } });
  fireEvent.change(screen.getByLabelText('Host'), { target: { value: host } });
  fireEvent.change(screen.getByLabelText('Port'), { target: { value: port } });
}

describe('CreateMqttServerPage wizard', () => {
  beforeEach(() => {
    Object.values(mocks).forEach((mock) => typeof mock === 'function' && mock.mockReset());
    mocks.test.mockResolvedValue(passing);
  });
  afterEach(cleanup);

  it('does not leave the first step with an empty name, empty host or an invalid port', async () => {
    renderPage();
    await fillAddress('', '', '1883');
    await press('Next');
    expect(screen.getByText('Enter a name.')).toBeInTheDocument();
    expect(screen.getByText('Enter the host name or IP address.')).toBeInTheDocument();

    await fillAddress('Broker', 'mqtt.local', '65536');
    await press('Next');
    expect(screen.getByText('Enter a whole number from 1 to 65535.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Username (Optional)')).toBeNull();
  });

  it('walks address, login and the automatic test, then saves and opens the new server', async () => {
    renderPage();
    await fillAddress();
    await press('Next');
    fireEvent.change(await screen.findByLabelText('Username (Optional)'), { target: { value: 'user' } });
    expect(mocks.test).not.toHaveBeenCalled();

    await press('Next');
    await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
    expect(mocks.test.mock.calls[0][0].body).toMatchObject({ host: 'mqtt.local', port: 1883, username: 'user' });
    expect(mocks.test.mock.calls[0][0].body).not.toHaveProperty('serverId');
    expect(await screen.findByText('Connection works')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save anyway' })).toBeNull();

    await press('Save');
    expect(mocks.create).toHaveBeenCalledTimes(1);
    expect(mocks.create.mock.calls[0][0].body).toMatchObject({ name: 'Broker', host: 'mqtt.local', username: 'user' });
    expect(mocks.create.mock.calls[0][0].body).not.toHaveProperty('password');

    mocks.createOptions?.onSuccess({ id: 9 });
    expect(mocks.success).toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('/devices/mqtt/servers/9');
  });

  it('offers to save anyway after a failed test, and to test again', async () => {
    mocks.test.mockResolvedValue(failing);
    renderPage();
    await fillAddress();
    await press('Next');
    await press('Next');
    expect(await screen.findByText(/Failed at TCP connection: ECONNREFUSED/)).toBeInTheDocument();

    mocks.test.mockResolvedValue(passing);
    await press('Test again');
    await waitFor(() => expect(screen.queryByText(/Failed at/)).toBeNull());
    expect(mocks.test).toHaveBeenCalledTimes(2);
    expect(await screen.findByRole('button', { name: 'Save' })).toBeInTheDocument();
  });

  it('shows Save anyway for a failed test', async () => {
    mocks.test.mockResolvedValue(failing);
    renderPage();
    await fillAddress();
    await press('Next');
    await press('Next');
    await press('Save anyway');
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('goes back a step with its entries kept', async () => {
    renderPage();
    await fillAddress('Kept', 'kept.local');
    await press('Next');
    await press('Back');
    expect(screen.getByLabelText('Name')).toHaveValue('Kept');
    expect(screen.getByLabelText('Host')).toHaveValue('kept.local');
  });

  it('leaves for the server list on cancel', async () => {
    renderPage();
    await press('Cancel');
    expect(mocks.navigate).toHaveBeenCalledWith('/devices/mqtt/servers');
  });
});
