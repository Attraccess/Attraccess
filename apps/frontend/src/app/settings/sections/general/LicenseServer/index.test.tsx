import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { LicenseServerCard } from '.';

const { api, toast, permissions } = vi.hoisted(() => ({
  api: { status: vi.fn(), sync: vi.fn() },
  toast: { success: vi.fn(), error: vi.fn() },
  permissions: new Set<string>(),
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
    UseGetSystemSettingsKeyFn: () => ['settings'],
  };
});
vi.mock('../../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));
vi.mock('../../../../../hooks/useAuth', () => ({
  useAuth: () => ({ hasPermission: (permission: string) => permissions.has(permission) }),
}));

const connected = {
  enabled: true,
  telemetryEnabled: true,
  serverUrl: 'https://license.attraccess.org',
  instanceId: 'inst-123',
  connection: 'connected-live',
  lastSyncAt: '2026-03-04T12:00:00.000Z',
  lastError: null,
  lastErrorAt: null,
  keyListVersion: 4,
};

function renderCard() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <LicenseServerCard />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

describe('LicenseServerCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    permissions.clear();
    permissions.add('system.settings.manage');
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
    expect(screen.getByText('4')).toBeInTheDocument();
    const note = screen.getByTestId('license-server-telemetry-note');
    expect(note).toHaveTextContent('daily report');
    expect(note).toHaveTextContent('TELEMETRY_ENABLED=false');
    expect(screen.getByRole('link', { name: /opt out/i })).toHaveAttribute(
      'href',
      'https://docs.attraccess.org/#/en/installation/license-server',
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
      lastError: 'fetch failed',
      lastErrorAt: '2026-03-05T08:00:00.000Z',
    });
    renderCard();
    expect(await screen.findByText('Unreachable')).toBeInTheDocument();
    expect(screen.getByText(/fetch failed/)).toBeInTheDocument();
    expect(screen.getByText(/keeps working offline/i)).toBeInTheDocument();
    expect(screen.queryByText('never')).toBeNull();
  });

  it('says it is disabled by LICENSE_SERVER_ENABLED and offers no sync or telemetry note', async () => {
    api.status.mockResolvedValue({ ...connected, enabled: false, telemetryEnabled: false, connection: 'disabled' });
    renderCard();
    expect(await screen.findByText(/Disabled by LICENSE_SERVER_ENABLED/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sync now' })).toBeNull();
    expect(screen.queryByTestId('license-server-telemetry-note')).toBeNull();
  });

  it('syncs on request and shows the resulting status', async () => {
    api.sync.mockResolvedValue({ ...connected, keyListVersion: 5 });
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(screen.getByText('5')).toBeInTheDocument());
    expect(api.sync).toHaveBeenCalledTimes(1);
  });

  it('reports a failed sync', async () => {
    api.sync.mockRejectedValue(Object.assign(new Error('unavailable'), { body: { message: 'No node' } }));
    renderCard();
    await userEvent.click(await screen.findByRole('button', { name: 'Sync now' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalled());
  });

  it('hides Sync now without the permission, and speaks German', async () => {
    permissions.clear();
    useTranslationState.getState().setLanguage('de');
    renderCard();
    expect(await screen.findByText('Verbunden')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /synchronisieren/i })).toBeNull();
    expect(screen.getByTestId('license-server-telemetry-note')).toHaveTextContent('täglich');
  });
});
