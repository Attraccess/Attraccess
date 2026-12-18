import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSession, WagoController } from '../api/client';
import { controller, createQueryClient, resetWagoApi, session, wagoApi as api } from './wagoController.test-fixture';
import { WagoControllerSection } from './WagoControllerSection';

const navigate = vi.hoisted(() => vi.fn());
const useDevicesGetFlows = vi.hoisted(() => vi.fn());
vi.mock('../api/client', async () => (await import('./wagoController.test-fixture')).wagoApi);
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));
vi.mock('../diagnostics/diagnostics', () => ({ useWagoDiagnostics: () => ({ data: undefined }) }));
vi.mock('../commissioning/CommissioningModal', () => ({
  CommissioningModal: ({
    isOpen,
    session,
    onConfigure,
  }: {
    isOpen: boolean;
    session: CommissioningSession | null;
    onConfigure: (id: number) => void;
  }) =>
    isOpen ? (
      <div role="region" aria-label="Commissioning">
        <p>Commissioning {session?.state}</p>
        <button onClick={() => onConfigure(1)}>Finish commissioning</button>
      </div>
    ) : null,
}));

let client: QueryClient;
beforeEach(() => {
  useTranslationState.setState({ language: 'en' });
  client = createQueryClient();
  resetWagoApi();
  useDevicesGetFlows.mockReturnValue({ data: { flows: [] } });
});
afterEach(() => {
  cleanup();
  useTranslationState.setState({ language: 'en' });
  client.clear();
  vi.clearAllMocks();
});

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

/** The Settings card of the controller, as the device page renders it. */
async function mount(row: WagoController = controller, sessions: CommissioningSession[] = [session]) {
  api.listControllers.mockResolvedValue([row]);
  api.listCommissioningSessions.mockResolvedValue(sessions);
  const view = render(
    <Providers>
      <WagoControllerSection deviceId={String(row.id)} />
    </Providers>,
  );
  await screen.findByRole('button', { name: 'Remove' });
  return view;
}

describe('removal', () => {
  it('removes a controller only after confirming, then returns to the device list', async () => {
    api.removeController.mockResolvedValue(undefined);
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Remove Fixture from Attraccess?')).toBeTruthy();
    expect(api.removeController).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledWith(1, false));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/devices'));
  });

  it('names the flows that use the controller before removing it', async () => {
    useDevicesGetFlows.mockReturnValue({
      data: { flows: [{ id: 3, name: 'Power', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' }] },
    });
    await mount();
    expect(useDevicesGetFlows).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(await within(confirm).findByText('Power (Laser)')).toBeTruthy();
    expect(useDevicesGetFlows.mock.lastCall?.[0]).toMatchObject({ path: { provider: 'wago', deviceId: '1' } });
  });

  it('still removes a controller whose flows could not be checked', async () => {
    useDevicesGetFlows.mockReturnValue({ isError: true });
    api.removeController.mockResolvedValue(undefined);
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(await within(confirm).findByText('The flows could not be checked')).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledWith(1, false));
  });

  it('keeps the remove confirmation open and shows why removing failed', async () => {
    api.removeController.mockRejectedValue(new Error('An active operation blocks removal.'));
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    expect((await within(confirm).findByRole('alert')).textContent).toContain('An active operation blocks removal.');
    // A retry clears the previous error first.
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledTimes(2));
    expect(await within(confirm).findAllByText('An active operation blocks removal.')).toHaveLength(1);
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(navigate).not.toHaveBeenCalled();
  });

  it('falls back to a general message when removing fails without one', async () => {
    api.removeController.mockRejectedValue('offline');
    await mount();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    expect((await within(confirm).findByRole('alert')).textContent).toContain('Could not remove the controller.');
  });

  it('offers force delete for a managed controller only after a removal failed, and warns before it skips the cleanup', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'verified', sessionId: 7, update: null });
    api.removeController.mockRejectedValueOnce(new Error('Removal stopped while verifying the removal.'));
    api.removeController.mockResolvedValue(undefined);
    await mount();
    await screen.findByText('Secure update access:', { exact: false });
    expect(screen.queryByRole('button', { name: 'Force delete' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/restores factory SSH with the stock root password/)).toBeTruthy();
    expect(within(confirm).getByText(/All outputs are switched off/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await within(confirm).findByText('Removal stopped while verifying the removal.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    // The error showed where the removal was confirmed; the card does not repeat it.
    expect(screen.queryByText('Removal stopped while verifying the removal.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Force delete' }));
    const force = await screen.findByRole('alertdialog', { name: 'Delete without cleaning up the CC100?' });
    expect(within(force).getByText(/may need a factory reset/)).toBeTruthy();
    expect(api.removeController).toHaveBeenCalledTimes(1);
    fireEvent.click(within(force).getByRole('button', { name: 'Force delete' }));
    await waitFor(() => expect(api.removeController).toHaveBeenLastCalledWith(1, true));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/devices'));
  });

  it('offers force delete up front for a controller without managed SSH access', async () => {
    api.removeController.mockResolvedValue(undefined);
    await mount();
    const forceButton = await screen.findByRole('button', { name: 'Force delete' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/has no managed SSH access to this CC100/)).toBeTruthy();
    expect(within(confirm).queryByText(/restores factory SSH/)).toBeNull();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(forceButton);
    const force = await screen.findByRole('alertdialog', { name: 'Delete without cleaning up the CC100?' });
    fireEvent.click(within(force).getByRole('button', { name: 'Force delete' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledWith(1, true));
    expect(api.removeController).toHaveBeenCalledTimes(1);
  });

  it('shows a failed force delete inside its dialog', async () => {
    api.removeController.mockRejectedValue(new Error('The controller registration is locked.'));
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Force delete' }));
    const force = await screen.findByRole('alertdialog', { name: 'Delete without cleaning up the CC100?' });
    fireEvent.click(within(force).getByRole('button', { name: 'Force delete' }));
    expect((await within(force).findByRole('alert')).textContent).toContain('The controller registration is locked.');
    expect(screen.getAllByText('The controller registration is locked.')).toHaveLength(1);
    fireEvent.click(within(force).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByText('The controller registration is locked.')).toBeNull();
    expect(screen.getByRole('button', { name: 'Force delete' })).toBeTruthy();
  });

  it('does not offer force delete when the server refused the user', async () => {
    api.removeController.mockRejectedValueOnce(new PluginApiError('Insufficient permissions', 403));
    await mount();
    await screen.findByRole('button', { name: 'Force delete' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await within(confirm).findByText('Insufficient permissions');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.queryByRole('button', { name: 'Force delete' })).toBeNull();
  });

  it('uses natural German labels for enrollment and removal', async () => {
    useTranslationState.setState({ language: 'de' });
    api.listControllers.mockResolvedValue([controller]);
    api.listCommissioningSessions.mockResolvedValue([session]);
    render(
      <Providers>
        <WagoControllerSection deviceId="1" />
      </Providers>,
    );
    expect(await screen.findByText('Registriert')).toBeTruthy();
    expect(screen.queryByText('Übernommen')).toBeNull();
    expect(screen.queryByText('Vertrauen')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Entfernen' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByRole('button', { name: 'Steuerung behalten' })).toBeTruthy();
  });
});
