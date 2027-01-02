import '@testing-library/jest-dom/vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { LicenseServer } from '.';

const { api, toast } = vi.hoisted(() => ({
  api: { status: vi.fn(), sync: vi.fn() },
  toast: { success: vi.fn(), warning: vi.fn(), error: vi.fn() },
}));

vi.mock('@attraccess/react-query-client', async () => {
  const { useMutation, useQuery } = await import('@tanstack/react-query');
  return {
    useGetLicenseServerStatus: () => useQuery({ queryKey: ['license-server-status'], queryFn: () => api.status() }),
    useSyncLicenseServer: (_client: unknown, options: object) =>
      useMutation({ mutationFn: () => api.sync(), ...options }),
    UseGetLicenseServerStatusKeyFn: () => ['license-server-status'],
    UseListLicenseKeysKeyFn: () => ['license-keys'],
    UseGetLicenseInformationKeyFn: () => ['license-information'],
    UseListLicenseModulesKeyFn: () => ['license-modules'],
    UseGetSystemSettingsKeyFn: () => ['settings'],
  };
});
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

const connected = {
  enabled: true,
  telemetryEnabled: true,
  serverUrl: 'https://license.attraccess.com',
  instanceId: 'inst-123',
  connection: 'connected-live',
  lastSyncAt: '2026-03-04T12:00:00.000Z',
  lastError: null,
  lastErrorCode: null,
  lastErrorAt: null,
  keyListVersion: 4,
};

let invalidate: ReturnType<typeof vi.spyOn>;
let queryClient: QueryClient;

function renderCard() {
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <LicenseServer />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const keyListVersion = () => screen.getByTestId('license-server-key-list-version');
const licenseQueriesRefreshed = () =>
  ['license-keys', 'license-information', 'settings'].every((key) =>
    invalidate.mock.calls.some(([filters]) => (filters as { queryKey: string[] }).queryKey[0] === key),
  );

describe('LicenseServer', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    api.status.mockResolvedValue(connected);
  });
  afterEach(() => {
    cleanup();
    useTranslationState.getState().setLanguage('en');
  });

  it('shows the connection, the instance id, the key list version and the telemetry note with its docs link', async () => {
    renderCard();
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.getByText('inst-123')).toBeInTheDocument();
    expect(keyListVersion()).toHaveTextContent(/^4$/);
    expect(screen.getByTestId('license-server-last-sync')).toHaveTextContent(
      new Intl.DateTimeFormat('en', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(connected.lastSyncAt)),
    );
    const note = screen.getByTestId('license-server-telemetry-note');
    expect(note).toHaveTextContent('daily report');
    expect(note).toHaveTextContent('TELEMETRY_ENABLED=false');
    expect(screen.getByRole('link', { name: /opt out/i })).toHaveAttribute(
      'href',
      'https://docs.attraccess.com/#/en/installation/license-server',
    );
  });

  it('says that telemetry is off', async () => {
    api.status.mockResolvedValue({ ...connected, telemetryEnabled: false });
    renderCard();
    expect(await screen.findByTestId('license-server-telemetry-note')).toHaveTextContent('Telemetry is off');
  });

  it('shows Unreachable with the last error and keeps the last sync time', async () => {
    api.status.mockResolvedValue({
      ...connected,
      connection: 'unreachable',
      lastError: 'Could not reach the license server (ECONNREFUSED)',
      lastErrorCode: 'unreachable',
      lastErrorAt: '2026-03-05T08:00:00.000Z',
    });
    renderCard();
    expect(await screen.findByText('Unreachable')).toBeInTheDocument();
    expect(screen.getByText('The license server could not be reached.')).toBeInTheDocument();
    expect(screen.getByText(/ECONNREFUSED/)).toBeInTheDocument();
    expect(screen.getByText(/^Last error on /)).toBeInTheDocument();
    expect(screen.getByText(/keeps working offline/i)).toBeInTheDocument();
    expect(screen.getByTestId('license-server-last-sync')).not.toHaveTextContent('never');
  });

  it('says "never" before the first sync and that the instance is not registered yet', async () => {
    api.status.mockResolvedValue({ ...connected, connection: 'registering', instanceId: null, lastSyncAt: null });
    renderCard();
    expect(await screen.findByText('Registering')).toBeInTheDocument();
    expect(screen.getByTestId('license-server-last-sync')).toHaveTextContent(/^never$/);
    expect(screen.getByText('not registered yet')).toBeInTheDocument();
  });

  it('shows a loading indicator, and a retry after a failed load', async () => {
    let failLoad!: (error: Error) => void;
    api.status.mockReturnValueOnce(new Promise((_resolve, reject) => (failLoad = reject)));
    renderCard();
    expect(screen.getByText(/Loading the license server status/)).toBeInTheDocument();

    failLoad(new Error('offline'));
    expect(await screen.findByText('The license server status could not be loaded.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('Connected')).toBeInTheDocument();
    expect(screen.queryByText('The license server status could not be loaded.')).toBeNull();
  });

  it('says it is disabled by LICENSE_SERVER_ENABLED and offers no sync or telemetry note', async () => {
    api.status.mockResolvedValue({ ...connected, enabled: false, telemetryEnabled: false, connection: 'disabled' });
    renderCard();
    expect(await screen.findByText(/Disabled by LICENSE_SERVER_ENABLED/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    expect(screen.queryByTestId('license-server-telemetry-note')).toBeNull();
  });

  it('syncs on request, shows the resulting status and refreshes the license keys for a new key list', async () => {
    api.sync.mockResolvedValue({ ...connected, keyListVersion: 5 });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(keyListVersion()).toHaveTextContent(/^5$/));
    expect(api.sync).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith({ title: 'Synced with the license server' });
    expect(licenseQueriesRefreshed()).toBe(true);
  });

  it('refreshes the license keys when a background check finds a new key list, not on the first load', async () => {
    renderCard();
    await waitFor(() => expect(keyListVersion()).toHaveTextContent(/^4$/));
    expect(licenseQueriesRefreshed()).toBe(false);

    api.status.mockResolvedValue({ ...connected, keyListVersion: 6 });
    await act(() => queryClient.refetchQueries({ queryKey: ['license-server-status'] }));
    await waitFor(() => expect(keyListVersion()).toHaveTextContent(/^6$/));
    expect(licenseQueriesRefreshed()).toBe(true);
  });

  it('warns with the error when a sync did not reach the license server', async () => {
    api.sync.mockResolvedValue({
      ...connected,
      connection: 'unreachable',
      lastError: 'Could not reach the license server (ECONNREFUSED)',
      lastErrorCode: 'unreachable',
      lastErrorAt: '2026-03-05T08:00:00.000Z',
    });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() =>
      expect(toast.warning).toHaveBeenCalledWith({
        title: 'The sync did not reach the license server',
        description: 'The license server could not be reached.',
      }),
    );
    expect(toast.success).not.toHaveBeenCalled();
    expect(licenseQueriesRefreshed()).toBe(false);
  });

  it('reports a failed sync', async () => {
    api.sync.mockRejectedValue(Object.assign(new Error('unavailable'), { body: { message: 'No node' } }));
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('speaks German', async () => {
    useTranslationState.getState().setLanguage('de');
    renderCard();
    expect(await screen.findByText('Verbunden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Jetzt synchronisieren' })).toBeInTheDocument();
    expect(screen.getByTestId('license-server-telemetry-note')).toHaveTextContent('täglich');
    expect(screen.getByTestId('license-server-telemetry-note')).toHaveTextContent('Attractaps');
  });

  it('translates the reason of the last error and keeps the detail next to it', async () => {
    useTranslationState.getState().setLanguage('de');
    api.status.mockResolvedValue({
      ...connected,
      lastError: 'A key list was refused (not-newer)',
      lastErrorCode: 'rejected-list',
      lastErrorAt: '2026-03-05T08:00:00.000Z',
    });
    renderCard();
    expect(await screen.findByText(/Schlüsselliste des Lizenzservers wurde abgelehnt/)).toBeInTheDocument();
    expect(screen.getByText('A key list was refused (not-newer)')).toBeInTheDocument();
  });
});
