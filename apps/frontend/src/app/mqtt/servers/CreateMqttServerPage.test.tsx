import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
  MqttClientIdMode: {
    AUTOMATIC: 'automatic',
    SHARED: 'shared',
    PER_SERVER: 'per_server',
    WITH_SERVER_NAME: 'with_server_name',
  },
  MqttClientIdNamePosition: { BEFORE: 'before', AFTER: 'after' },
  useMqttServersGetRunningServers: () => ({ data: { names: ['api-1', 'api-2'] } }),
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
  failedStep: null,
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

  it('does not leave the login step while the client ID mode lacks its ID', async () => {
    renderPage();
    await fillAddress();
    await press('Next');
    await press('Advanced');
    await userEvent.click(screen.getByRole('option', { name: /^Same ID for all servers/ }));
    await press('Next');
    expect(screen.getByText('Enter a client ID.')).toBeInTheDocument();
    expect(mocks.test).not.toHaveBeenCalled();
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

  it('offers Save anyway when the test request itself failed', async () => {
    mocks.test.mockRejectedValue(new Error('Forbidden'));
    renderPage();
    await fillAddress();
    await press('Next');
    await press('Next');
    expect(await screen.findByText('The test could not be run')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await press('Save anyway');
    expect(mocks.create).toHaveBeenCalledTimes(1);
  });

  it('ignores the answer of an earlier test that arrives after a later one', async () => {
    let answerFirst: (result: unknown) => void = () => undefined;
    mocks.test.mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)));
    renderPage();
    await fillAddress();
    await press('Next');
    await press('Next');
    await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));

    await press('Test again');
    expect(await screen.findByText('Connection works')).toBeInTheDocument();
    await act(async () => answerFirst(failing));
    expect(screen.queryByText(/Failed at/)).toBeNull();
    expect(screen.getByText('Connection works')).toBeInTheDocument();
  });

  it('moves on with Enter in a field, checking the step first', async () => {
    renderPage();
    await fillAddress('', 'mqtt.local');
    await userEvent.type(screen.getByLabelText('Host'), '{Enter}');
    expect(screen.getByText('Enter a name.')).toBeInTheDocument();
    expect(screen.queryByLabelText('Username (Optional)')).toBeNull();

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Broker' } });
    await userEvent.type(screen.getByLabelText('Host'), '{Enter}');
    expect(await screen.findByLabelText('Username (Optional)')).toBeInTheDocument();
    expect(mocks.test).not.toHaveBeenCalled();

    await userEvent.type(screen.getByLabelText('Username (Optional)'), 'user{Enter}');
    await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('moves the focus to the heading of the new step', async () => {
    renderPage();
    expect(screen.getByRole('heading', { name: 'Step 1 of 3: Address' })).not.toHaveFocus();
    await fillAddress();
    await press('Next');
    expect(screen.getByRole('heading', { name: 'Step 2 of 3: Login' })).toHaveFocus();
    await press('Back');
    expect(screen.getByRole('heading', { name: 'Step 1 of 3: Address' })).toHaveFocus();
  });

  it('lists the steps with the current one marked', async () => {
    renderPage();
    const steps = screen.getByRole('list', { name: 'Steps' });
    expect(steps.querySelector('[aria-current="step"]')).toHaveTextContent('1. Address');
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
