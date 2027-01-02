import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useReducer } from 'react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EditMqttServerPage } from './EditMqttServerPage';

const server = {
  id: 4,
  name: 'Broker',
  host: 'mqtt.local',
  port: 1883,
  useTls: false,
  username: 'user',
  hasPassword: true,
  clientIdMode: 'automatic',
  clientId: null,
  clientIdNamePosition: 'after',
  clientIdsByServer: [],
};

interface UpdateOptions {
  onSuccess: (saved: object, variables: { path: { id: number } }) => void;
  onError: (err: unknown) => void;
}

const mocks = vi.hoisted(() => ({
  update: vi.fn(),
  test: vi.fn(),
  navigate: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  status: undefined as unknown,
  loadFailed: false,
  refreshFailed: false,
  refresh: () => undefined as void,
  server: undefined as Record<string, unknown> | undefined,
  permissions: [] as string[],
  updateOptions: undefined as undefined | UpdateOptions,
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
  useMqttServersGetStatusKey: 'MqttServersGetStatus',
  UseMqttServersGetOneByIdKeyFn: (options: object) => ['MqttServersGetOneById', options],
  useMqttServersGetOneById: () => {
    const [, refresh] = useReducer((count: number) => count + 1, 0);
    mocks.refresh = refresh;
    return {
      data: mocks.loadFailed ? undefined : (mocks.server ?? server),
      isLoading: false,
      isError: mocks.loadFailed || mocks.refreshFailed,
    };
  },
  useMqttServersGetStatus: () => ({ data: mocks.status, isLoading: false }),
  useMqttServersUpdateOne: (_key: unknown, options: UpdateOptions) => {
    mocks.updateOptions = options;
    return { mutate: mocks.update, isPending: false };
  },
  useMqttServersTestConnection: () => ({ mutateAsync: mocks.test, isPending: false }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: mocks.success, error: mocks.error }),
}));
vi.mock('../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => mocks.permissions.includes(permission) }),
}));
vi.mock('../../../components/licenseRefusal/useModuleLicense', () => ({
  useModuleLicense: () => ({ status: 'licensed', refusal: null }),
}));
vi.mock('./scada/ScadaFeedSection', () => ({
  ScadaFeedSection: () => <input aria-label="SCADA draft" data-testid="scada-feed" />,
}));
vi.mock('../explorer/MqttMessageExplorer', () => ({ MqttMessageExplorer: () => <span data-testid="explorer" /> }));
vi.mock('../explorer/permission', () => ({ MQTT_EXPLORER_PERMISSION: 'mqtt.explorer' }));
vi.mock('../../plugins/PluginSlot', () => ({ PluginSlot: () => <span data-testid="detail-slot" /> }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}));

let queryClient = new QueryClient();
function renderPage() {
  queryClient = new QueryClient();
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/devices/mqtt/servers/4']}>
        <Link to="/devices/mqtt/servers/5">Other server</Link>
        <Routes>
          <Route path="/devices/mqtt/servers/:serverId" element={<EditMqttServerPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const passwordInput = () =>
  document.querySelector('[data-cy="edit-mqtt-server-form-password-input"]') as HTMLInputElement;
const clearCheckbox = () => screen.getByRole('checkbox', { name: /Clear saved password/ });
const lastUpdateBody = () => mocks.update.mock.calls.at(-1)?.[0].body;
const lastTestBody = () => mocks.test.mock.calls.at(-1)?.[0].body;

describe('EditMqttServerPage', () => {
  beforeEach(() => {
    mocks.update.mockReset();
    mocks.test.mockReset().mockResolvedValue({ ok: true, failedStep: null, steps: [] });
    mocks.navigate.mockReset();
    mocks.success.mockReset();
    mocks.error.mockReset();
    mocks.status = {};
    mocks.loadFailed = false;
    mocks.refreshFailed = false;
    mocks.server = undefined;
    mocks.permissions = [];
    mocks.updateOptions = undefined;
  });
  afterEach(cleanup);

  it('says so when the server cannot be loaded', () => {
    mocks.loadFailed = true;
    renderPage();
    expect(document.querySelector('[data-cy="edit-mqtt-server-page-not-found"]')).toHaveTextContent(
      'This MQTT server does not exist',
    );
  });

  it('shows the live status chip and the error in the header, the name apart for truncation', () => {
    mocks.status = { '4': { state: 'error', since: '2026-12-20T10:00:00Z', lastError: 'ECONNREFUSED' } };
    renderPage();
    expect(document.querySelector('[data-cy="edit-mqtt-server-status-chip"]')).toHaveTextContent('Error');
    expect(screen.getByText('ECONNREFUSED')).toBeInTheDocument();
    expect(document.querySelector('[data-title-text]')).toHaveTextContent(/^Broker$/);
  });

  it('shows an unknown status when the server is missing from the status answer', () => {
    renderPage();
    expect(document.querySelector('[data-cy="edit-mqtt-server-status-chip"]')).toHaveAttribute('data-state', 'unknown');
  });

  it('saves the host and name without surrounding spaces, as the test sends them', async () => {
    renderPage();
    const host = document.querySelector('[data-cy="edit-mqtt-server-form-host-input"]') as HTMLInputElement;
    await userEvent.clear(host);
    await userEvent.type(host, '  broker.local  ');
    await press('Save');
    expect(lastUpdateBody()).toMatchObject({ host: 'broker.local', name: 'Broker' });
  });

  it('submits the form as Save: the header button belongs to it', async () => {
    renderPage();
    const save = screen.getByRole('button', { name: 'Save' });
    expect(save).toHaveAttribute('type', 'submit');
    expect(save).toHaveAttribute('form', 'edit-mqtt-server-form');
    expect(screen.getByRole('button', { name: 'Test connection' })).toHaveAttribute('type', 'button');

    fireEvent.submit(document.getElementById('edit-mqtt-server-form') as HTMLFormElement);
    expect(mocks.update).toHaveBeenCalledTimes(1);
  });

  describe('password', () => {
    it('offers no saved password to keep or clear when the server has none', () => {
      mocks.server = { ...server, hasPassword: false };
      renderPage();
      expect(screen.queryByRole('checkbox', { name: /Clear saved password/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/Leave empty to keep the saved password/)).not.toBeInTheDocument();
    });

    it('keeps the saved password when none is typed', async () => {
      renderPage();
      await press('Save');
      expect(mocks.update.mock.calls[0][0]).toMatchObject({ path: { id: 4 } });
      expect(lastUpdateBody()).not.toHaveProperty('password');
    });

    it('sends a typed password as typed', async () => {
      renderPage();
      await userEvent.type(passwordInput(), ' new secret ');
      await press('Save');
      expect(lastUpdateBody().password).toBe(' new secret ');
    });

    it('keeps the saved password when a typed one is erased again', async () => {
      renderPage();
      await userEvent.type(passwordInput(), 'typo');
      await userEvent.clear(passwordInput());
      await press('Save');
      expect(lastUpdateBody()).not.toHaveProperty('password');
    });

    it('clears it on request, with the field disabled, and keeps it again once unticked', async () => {
      renderPage();
      await userEvent.type(passwordInput(), 'typed');
      await userEvent.click(clearCheckbox());
      expect(passwordInput()).toBeDisabled();
      expect(passwordInput()).toHaveValue('');
      await press('Save');
      expect(lastUpdateBody().password).toBe('');

      await userEvent.click(clearCheckbox());
      expect(passwordInput()).not.toBeDisabled();
      await press('Save');
      expect(lastUpdateBody()).not.toHaveProperty('password');
    });
  });

  describe('connection test request', () => {
    it('leaves the password out and does not clear it when the field is empty', async () => {
      renderPage();
      await press('Test connection');
      await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
      expect(lastTestBody()).toMatchObject({ host: 'mqtt.local', port: 1883, serverId: 4, clearPassword: false });
      expect(lastTestBody()).not.toHaveProperty('password');
    });

    it('asks for no password once Clear saved password is ticked', async () => {
      renderPage();
      await userEvent.click(clearCheckbox());
      await press('Test connection');
      await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
      expect(lastTestBody()).toMatchObject({ clearPassword: true });
      expect(lastTestBody()).not.toHaveProperty('password');
    });

    it('sends a typed password', async () => {
      renderPage();
      await userEvent.type(passwordInput(), 'typed');
      await press('Test connection');
      await waitFor(() => expect(mocks.test).toHaveBeenCalledTimes(1));
      expect(lastTestBody()).toMatchObject({ password: 'typed', clearPassword: false });
    });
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
    expect(await screen.findByText('Connection works')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Host'), { target: { value: 'other.local' } });
    expect(await screen.findByText(/settings changed after this test/)).toBeInTheDocument();
  });

  it('goes back to the list after a save', () => {
    renderPage();
    const key = ['MqttServersGetOneById', { path: { id: 4 } }];
    const saved = { ...server, host: 'saved.local' };
    mocks.updateOptions?.onSuccess(saved, { path: { id: 4 } });
    // Opened again before, or without, a reload, the page starts from what was saved.
    expect(queryClient.getQueryData(key)).toEqual(saved);
    expect(mocks.success).toHaveBeenCalled();
    expect(mocks.navigate).toHaveBeenCalledWith('/devices/mqtt/servers');
  });

  it("shows the server's message when it refuses the save", () => {
    renderPage();
    mocks.updateOptions?.onError({
      status: 409,
      message: 'Conflict',
      body: { message: 'Another SCADA feed already publishes as this group' },
    });
    expect(mocks.error).toHaveBeenCalledWith(
      expect.objectContaining({ description: 'Another SCADA feed already publishes as this group' }),
    );
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  describe('client ID', () => {
    const openAdvanced = () => press('Advanced');
    const choose = (name: string) => userEvent.click(screen.getByRole('option', { name: new RegExp(`^${name}`) }));
    const field = (name: string) => screen.getByRole('textbox', { name });

    it('needs an ID for the same ID on all servers, and opens the section to say so', async () => {
      mocks.server = { ...server, clientIdMode: 'shared', clientId: '' };
      renderPage();
      await press('Save');
      expect(mocks.update).not.toHaveBeenCalled();
      expect(await screen.findByText('Enter a client ID.')).toBeInTheDocument();
      // It may be below the fold.
      await waitFor(() => expect(field('Client ID')).toHaveFocus());

      // Closed again, a second refused save opens it again.
      await openAdvanced();
      expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-expanded', 'false');
      await press('Save');
      expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-expanded', 'true');
      await waitFor(() => expect(field('Client ID')).toHaveFocus());

      await userEvent.type(field('Client ID'), 'workshop');
      await press('Save');
      expect(lastUpdateBody()).toMatchObject({ clientIdMode: 'shared', clientId: 'workshop' });
    });

    it('previews the ID plus server name for the running servers', async () => {
      renderPage();
      await openAdvanced();
      await choose('ID plus server name');
      await userEvent.type(field('Client ID'), 'workshop');
      const preview = document.querySelector('[data-cy="edit-mqtt-server-form-client-id-preview"]');
      expect(preview).toHaveTextContent('workshop-api-1');
      expect(preview).toHaveTextContent('workshop-api-2');
      expect(screen.getByText(/Set ATTRACCESS_INSTANCE_NAME/)).toBeInTheDocument();
      await press('Test connection');
      expect(lastTestBody()).toMatchObject({ clientIdMode: 'with_server_name', clientId: 'workshop' });
    });

    it('offers running servers without an entry and takes others by name', async () => {
      mocks.server = {
        ...server,
        clientIdMode: 'per_server',
        clientIdsByServer: [{ serverName: 'api-1', clientId: 'one' }],
      };
      renderPage();
      await openAdvanced();
      expect(screen.queryByRole('button', { name: 'api-1' })).toBeNull();
      await press('api-2');
      expect(screen.queryByRole('button', { name: 'api-2' })).toBeNull();
      expect(screen.getAllByRole('textbox', { name: 'Client ID' })[1]).toHaveFocus();
      await userEvent.type(screen.getAllByRole('textbox', { name: 'Client ID' })[1], 'one');
      expect(screen.getByText('Another server already uses this ID.')).toBeInTheDocument();
      await press('Save');
      expect(mocks.update).not.toHaveBeenCalled();

      await press('Remove api-2');
      expect(screen.getByRole('button', { name: 'Add another server' })).toHaveFocus();
      await press('Add another server');
      expect(screen.getAllByRole('textbox', { name: 'Server name' })[1]).toHaveFocus();
      expect(screen.getByRole('button', { name: 'Remove this entry' })).toBeInTheDocument();
      await userEvent.type(screen.getAllByRole('textbox', { name: 'Server name' })[1], 'backup');
      await userEvent.type(screen.getAllByRole('textbox', { name: 'Client ID' })[1], 'two');
      await press('Save');
      expect(lastUpdateBody()).toMatchObject({
        clientIdMode: 'per_server',
        clientId: '',
        clientIdsByServer: [
          { serverName: 'api-1', clientId: 'one' },
          { serverName: 'backup', clientId: 'two' },
        ],
      });
    });

    it('leaves out what the automatic mode does not use', async () => {
      mocks.server = { ...server, clientIdMode: 'shared', clientId: 'workshop' };
      renderPage();
      await openAdvanced();
      await choose('Automatic');
      await press('Save');
      expect(lastUpdateBody()).toMatchObject({ clientIdMode: 'automatic', clientId: '', clientIdsByServer: [] });
    });
  });

  it('shows the TLS fields once TLS is on, with the advanced section collapsed', async () => {
    renderPage();
    expect(screen.queryByLabelText('CA Certificate (Optional)')).toBeNull();
    await userEvent.click(screen.getByRole('switch', { name: 'Use TLS/SSL' }));
    expect(screen.getByLabelText('CA Certificate (Optional)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Advanced' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('textbox', { name: 'Client ID' })).toBeNull();
    expect(screen.getByTestId('detail-slot')).toBeInTheDocument();
  });

  describe('while the server is loaded again', () => {
    const input = (name: string) =>
      document.querySelector(`[data-cy="edit-mqtt-server-form-${name}-input"]`) as HTMLInputElement;
    const refetch = (change: object) => {
      mocks.server = { ...server, ...change };
      act(() => mocks.refresh());
    };

    it('keeps edited fields and the typed password, and updates the others', async () => {
      renderPage();
      await userEvent.clear(input('host'));
      await userEvent.type(input('host'), 'typed.local');
      await userEvent.type(passwordInput(), 'secret');
      refetch({ host: 'other.local', name: 'Renamed', port: 8883, username: 'someone' });

      expect(input('host')).toHaveValue('typed.local');
      expect(passwordInput()).toHaveValue('secret');
      await press('Save');
      expect(lastUpdateBody()).toMatchObject({
        host: 'typed.local',
        password: 'secret',
        name: 'Renamed',
        port: 8883,
        username: 'someone',
      });
    });

    it('starts from the stored values of another server', async () => {
      renderPage();
      await userEvent.type(input('host'), '-typed');
      await userEvent.type(passwordInput(), 'secret');
      mocks.server = { ...server, id: 5, host: 'second.local' };
      await userEvent.click(screen.getByRole('link', { name: 'Other server' }));
      expect(input('host')).toHaveValue('second.local');
      expect(passwordInput()).toHaveValue('');
    });

    it('keeps the choice to clear the saved password', async () => {
      renderPage();
      await userEvent.click(clearCheckbox());
      refetch({ name: 'Renamed' });
      expect(clearCheckbox()).toBeChecked();
      await press('Save');
      expect(lastUpdateBody()).toMatchObject({ name: 'Renamed', password: '' });
    });

    it('keeps the editor, its edits and the SCADA draft when a refresh fails', async () => {
      mocks.permissions = ['resources.update'];
      renderPage();
      await userEvent.type(input('host'), '-typed');
      await userEvent.click(screen.getByRole('button', { name: 'SCADA feed' }));
      await userEvent.type(screen.getByTestId('scada-feed'), 'draft');
      mocks.refreshFailed = true;
      act(() => mocks.refresh());

      expect(document.querySelector('[data-cy="edit-mqtt-server-page-not-found"]')).toBeNull();
      expect(input('host')).toHaveValue('mqtt.local-typed');
      expect(screen.getByTestId('scada-feed')).toHaveValue('draft');
    });
  });

  describe('SCADA feed and message explorer', () => {
    it('are left out without their permissions', () => {
      renderPage();
      expect(screen.queryByRole('button', { name: 'SCADA feed' })).toBeNull();
      expect(screen.queryByRole('button', { name: 'Message explorer' })).toBeNull();
    });

    it('keep the SCADA feed mounted while collapsed, so its draft survives', async () => {
      mocks.permissions = ['resources.update'];
      renderPage();
      const trigger = screen.getByRole('button', { name: 'SCADA feed' });
      expect(screen.getByTestId('scada-feed')).toBeInTheDocument();

      await userEvent.click(trigger);
      await userEvent.type(screen.getByTestId('scada-feed'), 'draft');
      await userEvent.click(trigger);
      expect(trigger).toHaveAttribute('aria-expanded', 'false');
      expect(screen.getByTestId('scada-feed')).toHaveValue('draft');
    });

    it('mounts the message explorer only while its section is open', async () => {
      mocks.permissions = ['mqtt.explorer'];
      renderPage();
      const trigger = screen.getByRole('button', { name: 'Message explorer' });
      expect(screen.queryByTestId('explorer')).toBeNull();

      await userEvent.click(trigger);
      expect(screen.getByTestId('explorer')).toBeInTheDocument();
      await userEvent.click(trigger);
      expect(screen.queryByTestId('explorer')).toBeNull();
    });
  });
});
