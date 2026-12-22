import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MqttServerList } from './MqttServerList';

const mocks = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  navigate: vi.fn(),
  statuses: {} as Record<string, unknown>,
  statusLoading: false,
  servers: [] as { id: number; name: string; host: string; port: number }[],
}));

const BROKER = { id: 3, name: 'Broker & Co', host: 'mqtt.local', port: 1883 };

vi.mock('@attraccess/react-query-client', () => ({
  useMqttServersGetAllKey: 'MqttServersGetAll',
  useMqttServersGetAll: () => ({ data: mocks.servers, isLoading: false, error: null }),
  useMqttServersGetStatus: () => ({
    data: mocks.statusLoading ? undefined : mocks.statuses,
    isLoading: mocks.statusLoading,
  }),
  useMqttServersDeleteOne: () => ({ mutateAsync: mocks.mutateAsync }),
}));
vi.mock('../../../components/toastProvider', () => ({
  useToastMessage: () => ({ success: mocks.success, error: mocks.error }),
}));
vi.mock('../../plugins/PluginSlot', () => ({ PluginSlot: () => <span data-testid="row-slot" /> }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => mocks.navigate,
}));

function renderList() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <MqttServerList />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

async function openMenuItem(name: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Actions for Broker & Co' }));
  await userEvent.click(await screen.findByRole('menuitem', { name }));
}

describe('MqttServerList', () => {
  beforeEach(() => {
    mocks.mutateAsync.mockReset().mockResolvedValue(undefined);
    mocks.navigate.mockReset();
    mocks.statuses = {};
    mocks.statusLoading = false;
    mocks.servers = [BROKER];
  });
  afterEach(cleanup);

  it('renders the plugin slot next to the name, not in the actions cell', () => {
    renderList();
    const nameCell = screen.getByText('Broker & Co').closest('[role="rowheader"], [role="gridcell"]');
    expect(within(nameCell as HTMLElement).getByTestId('row-slot')).toBeInTheDocument();
  });

  it.each([
    ['connected', { state: 'connected', since: '2026-12-20T10:00:00Z', lastError: null }, 'Connected'],
    ['connecting', { state: 'connecting', since: '2026-12-20T10:00:00Z', lastError: null }, 'Connecting…'],
    ['error', { state: 'error', since: '2026-12-20T10:00:00Z', lastError: 'ECONNREFUSED' }, 'Error'],
    ['not_in_use', { state: 'not_in_use', since: null, lastError: null }, 'Not in use'],
  ])('shows the %s status as a chip', (state, status, label) => {
    mocks.statuses = { '3': status };
    renderList();
    const chip = document.querySelector('[data-cy="mqtt-server-list-status-3"]') as HTMLElement;
    expect(chip).toHaveTextContent(label);
    expect(chip).toHaveAttribute('data-state', state);
  });

  it('says why a server is in error', () => {
    mocks.statuses = { '3': { state: 'error', since: '2026-12-20T10:00:00Z', lastError: 'ECONNREFUSED' } };
    renderList();
    expect(screen.getByText('ECONNREFUSED')).toBeInTheDocument();
  });

  it('says since when a connection is retried, as a time today', () => {
    const since = new Date();
    since.setHours(9, 5, 0, 0);
    mocks.statuses = { '3': { state: 'connecting', since: since.toISOString(), lastError: null } };
    renderList();
    expect(screen.getByText(/^retrying since 09:05/)).toBeInTheDocument();
  });

  it('adds the date to a retry that began before today', () => {
    mocks.statuses = { '3': { state: 'connecting', since: '2025-06-01T10:00:00Z', lastError: null } };
    renderList();
    expect(screen.getByText(/^retrying since .*2025/)).toBeInTheDocument();
  });

  it('shows no chip before the first status answer', () => {
    mocks.statusLoading = true;
    renderList();
    expect(document.querySelector('[data-cy="mqtt-server-list-status-3"]')).toBeNull();
  });

  it('shows an unknown chip for a server the status answer leaves out', () => {
    renderList();
    const chip = document.querySelector('[data-cy="mqtt-server-list-status-3"]') as HTMLElement;
    expect(chip).toHaveAttribute('data-state', 'unknown');
    expect(chip).toHaveTextContent('Unknown');
  });

  it('sorts by status from errors to idle servers, unknown ones last', async () => {
    const states = ['connected', 'not_in_use', 'error', 'connecting'] as const;
    mocks.servers = [
      { id: 1, name: 'Unknown', host: 'a', port: 1 },
      ...states.map((state, index) => ({ id: index + 2, name: state, host: 'a', port: 1 })),
    ];
    mocks.statuses = Object.fromEntries(
      states.map((state, index) => [String(index + 2), { state, since: null, lastError: null }]),
    );
    renderList();
    await userEvent.click(screen.getByRole('columnheader', { name: /Status/ }));
    const order = Array.from(document.querySelectorAll('[data-cy^="mqtt-server-list-status-"]')).map((chip) =>
      chip.getAttribute('data-state'),
    );
    expect(order).toEqual(['error', 'connecting', 'connected', 'not_in_use', 'unknown']);
  });

  it('opens the editor from the menu', async () => {
    renderList();
    await openMenuItem('Edit server');
    expect(mocks.navigate).toHaveBeenCalledWith('/devices/mqtt/servers/3');
  });

  it('deletes a server only after the confirmation, which names it', async () => {
    renderList();
    await openMenuItem('Delete server');
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete Broker & Co?' });
    expect(mocks.mutateAsync).not.toHaveBeenCalled();

    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(mocks.mutateAsync).not.toHaveBeenCalled();

    await openMenuItem('Delete server');
    await screen.findByRole('alertdialog');
    await userEvent.click(
      document.querySelector('[data-cy="mqtt-server-list-delete-confirmation-delete-button"]') as HTMLElement,
    );
    expect(mocks.mutateAsync).toHaveBeenCalledWith({ path: { id: 3 } });
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  });

  it('lists the devices that still use a server instead of deleting it', async () => {
    const devices = [{ id: 'd-1', name: 'Plug & Co' }];
    mocks.mutateAsync.mockRejectedValue({ status: 409, body: { code: 'MQTT_SERVER_USED_BY_DEVICES', devices } });
    renderList();
    await openMenuItem('Delete server');
    await userEvent.click(
      document.querySelector('[data-cy="mqtt-server-list-delete-confirmation-delete-button"]') as HTMLElement,
    );
    const dialog = await screen.findByRole('alertdialog', { name: 'Broker & Co was not deleted' });
    expect(within(dialog).getByRole('link', { name: 'Plug & Co' })).toHaveAttribute(
      'href',
      '/devices/mqtt/d-1/settings',
    );
  });
});
