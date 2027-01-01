import '@testing-library/jest-dom/vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { listLicenseModules, setLicenseModuleEnabled } from '@attraccess/react-query-client';
import { waitForServerRestart } from '../../../../utils/serverRestart';
import { LicenseModules } from './LicenseModules';

// The real hooks against faked requests, so the switch follows the stored value.
vi.mock('@attraccess/react-query-client', async () => {
  const { useMutation, useQuery } = await import('@tanstack/react-query');
  const listLicenseModules = vi.fn();
  const setLicenseModuleEnabled = vi.fn();
  return {
    listLicenseModules,
    setLicenseModuleEnabled,
    useListLicenseModules: () => useQuery({ queryKey: ['license-modules'], queryFn: () => listLicenseModules() }),
    useSetLicenseModuleEnabled: () => useMutation({ mutationFn: (request) => setLicenseModuleEnabled(request) }),
    UseListLicenseModulesKeyFn: () => ['license-modules'],
    useGetPluginSystemStatus: () => ({ refetch: async () => ({ data: server.status }) }),
  };
});
const { toast, server, reloadPage } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  server: { status: undefined as { instanceId: string } | undefined },
  reloadPage: vi.fn(),
}));
vi.mock('../../../../utils/reloadPage', () => ({ reloadPage }));
vi.mock('../../../../utils/serverRestart', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../../../utils/serverRestart')>();
  return { ...original, waitForServerRestart: vi.fn(original.waitForServerRestart) };
});
vi.mock('../../../../components/toastProvider', () => ({ useToastMessage: () => toast }));

let stored: Array<{ module: string; enabled: boolean; restartsServer: boolean }>;

function renderModules() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <LicenseModules />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

const switchOf = (name: RegExp) => screen.findByRole('switch', { name });
const confirmButton = () => document.querySelector('[data-cy="license-module-confirm"]') as HTMLElement;

describe('LicenseModules', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    server.status = undefined;
    stored = [
      { module: 'billing', enabled: true, restartsServer: false },
      { module: 'maintenance', enabled: false, restartsServer: false },
      { module: 'wago', enabled: false, restartsServer: true },
      { module: 'reservations', enabled: true, restartsServer: false },
    ];
    vi.mocked(listLicenseModules).mockImplementation(async () => stored.map((entry) => ({ ...entry })) as never);
    vi.mocked(setLicenseModuleEnabled).mockImplementation((async ({
      path,
      body,
    }: {
      path: { module: string };
      body: { enabled: boolean };
    }) => {
      stored = stored.map((entry) => (entry.module === path.module ? { ...entry, enabled: body.enabled } : entry));
      return stored;
    }) as never);
  });

  afterEach(cleanup);

  it('asks before switching off, says what stops, and saves at once', async () => {
    renderModules();

    await userEvent.click(await switchOf(/Billing/));
    expect(screen.getByRole('alertdialog', { name: 'Switch off Billing?' })).toHaveTextContent(
      'A session that ends or starts while billing is switched off is never charged later.',
    );
    expect(setLicenseModuleEnabled).not.toHaveBeenCalled();

    await userEvent.click(confirmButton());
    expect(setLicenseModuleEnabled).toHaveBeenCalledWith({ path: { module: 'billing' }, body: { enabled: false } });
    await waitFor(async () => expect(await switchOf(/Billing/)).not.toBeChecked());
  });

  it('switches a module on without asking', async () => {
    renderModules();

    await userEvent.click(await switchOf(/Maintenance/));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    expect(setLicenseModuleEnabled).toHaveBeenCalledWith({ path: { module: 'maintenance' }, body: { enabled: true } });
    await waitFor(async () => expect(await switchOf(/Maintenance/)).toBeChecked());
  });

  it('keeps the same switch, and so the keyboard focus, when its value changes', async () => {
    renderModules();
    const billing = await switchOf(/Billing/);

    billing.focus();
    await userEvent.keyboard(' ');
    await userEvent.click(confirmButton());
    await waitFor(() => expect(billing).not.toBeChecked());
    await waitFor(() => expect(billing).toHaveFocus());

    await userEvent.keyboard(' ');
    await waitFor(() => expect(billing).toBeChecked());
    expect(await switchOf(/Billing/)).toBe(billing);
    expect(billing).toHaveFocus();
  });

  it('asks before switching on a module whose plugin restarts the server', async () => {
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));

    expect(screen.getByRole('alertdialog', { name: 'Switch on WAGO?' })).toHaveTextContent('server restarts');
    expect(setLicenseModuleEnabled).not.toHaveBeenCalled();
  });

  it.each([
    [true, 'The plugin is unloaded and the server restarts.'],
    [false, 'No running plugin uses this module, so nothing restarts.'],
  ])('says what switching off a plugin module does when it restarts the server: %s', async (restartsServer, text) => {
    stored = [{ module: 'reservations', enabled: true, restartsServer }];
    renderModules();

    await userEvent.click(await switchOf(/Reservations/));

    expect(screen.getByRole('alertdialog', { name: 'Switch off Reservations?' })).toHaveTextContent(text);
  });

  it('switches on a plugin module without asking when no server restarts', async () => {
    stored = [{ module: 'wago', enabled: false, restartsServer: false }];
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));

    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith({ title: 'WAGO switched on', description: undefined }),
    );
    expect(waitForServerRestart).not.toHaveBeenCalled();
  });

  it('reloads the page once the restarted server answers', async () => {
    server.status = { instanceId: 'before' };
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));
    await userEvent.click(confirmButton());
    await waitFor(() => expect(waitForServerRestart).toHaveBeenCalledWith('before', expect.any(Function)));
    expect(reloadPage).not.toHaveBeenCalled();

    server.status = { instanceId: 'after' };
    await waitFor(() => expect(reloadPage).toHaveBeenCalledTimes(1));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('reports a server that does not come back in time', async () => {
    server.status = { instanceId: 'before' };
    vi.mocked(waitForServerRestart).mockRejectedValueOnce(new Error('timed out'));
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));
    await userEvent.click(confirmButton());

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith({
        title: 'The server did not come back in time',
        description: 'Reload the page in a moment.',
      }),
    );
    expect(reloadPage).not.toHaveBeenCalled();
  });

  it('says that the server restarts when the module has a plugin', async () => {
    server.status = { instanceId: 'before' };
    vi.mocked(waitForServerRestart).mockResolvedValueOnce(undefined as never);
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));
    await userEvent.click(confirmButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith({
        title: 'WAGO switched on',
        description: 'The server is restarting. This page reloads when it is back.',
      }),
    );
  });

  it('asks to reload the page when it cannot tell the restarted server from the old one', async () => {
    renderModules();

    await userEvent.click(await switchOf(/WAGO/));
    await userEvent.click(confirmButton());

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith({
        title: 'WAGO switched on',
        description: 'The server is restarting. Reload the page in a moment.',
      }),
    );
  });

  it('keeps the stored value and reports the error when saving fails', async () => {
    vi.mocked(setLicenseModuleEnabled).mockRejectedValue(new Error('down'));
    renderModules();

    await userEvent.click(await switchOf(/Maintenance/));

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(await switchOf(/Maintenance/)).not.toBeChecked();
  });

  it('says so when the license grants no module, and when the list cannot be loaded', async () => {
    stored = [];
    renderModules();
    expect(await screen.findByText('The license grants no modules.')).toBeInTheDocument();
    cleanup();

    vi.mocked(listLicenseModules).mockRejectedValue(new Error('down'));
    renderModules();
    expect(await screen.findByText('The modules could not be loaded.')).toBeInTheDocument();
  });
});
