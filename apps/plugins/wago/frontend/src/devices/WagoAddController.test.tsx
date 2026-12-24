import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSession, WagoController } from '../api/client';
import { controller, createQueryClient, resetWagoApi, session, wagoApi as api } from './wagoController.test-fixture';
import { WagoAddController } from './WagoAddController';

const useDevicesGetFlows = vi.hoisted(() => vi.fn());
vi.mock('../api/client', async () => (await import('./wagoController.test-fixture')).wagoApi);
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows }));
vi.mock('../commissioning/CommissioningModal', () => ({
  CommissioningModal: ({
    isOpen,
    session,
    onConfigure,
    onOpenChange,
  }: {
    isOpen: boolean;
    session: CommissioningSession | null;
    onConfigure: (id: number) => void;
    onOpenChange: (open: boolean) => void;
  }) =>
    isOpen ? (
      <div role="region" aria-label="Commissioning">
        <p>{session ? `Commissioning session ${session.id} ${session.state}` : 'New commissioning'}</p>
        <button onClick={() => onConfigure(9)}>Finish commissioning</button>
        <button onClick={() => onOpenChange(false)}>Close commissioning</button>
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

const reported = {
  ...controller,
  id: 4,
  hardwareId: 'cc100-new',
  name: null,
  trustState: 'untrusted',
  connectivity: 'untrusted',
} as WagoController;

function Providers({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={client}>
      <MemoryRouter>{children}</MemoryRouter>
    </QueryClientProvider>
  );
}

/** The add page of the WAGO kind, as the core add page renders it. */
function mount(controllers: WagoController[], sessions: CommissioningSession[]) {
  api.listControllers.mockResolvedValue(controllers);
  api.listCommissioningSessions.mockResolvedValue(sessions);
  const props = { onAdded: vi.fn(), onCancel: vi.fn() };
  const view = render(
    <Providers>
      <WagoAddController {...props} />
    </Providers>,
  );
  return { ...props, ...view };
}

/** The list entry whose first line is `name`. */
async function entry(name: string) {
  await waitFor(() => expect(screen.getAllByRole('listitem').length).toBeGreaterThan(0));
  const match = screen
    .getAllByRole('listitem')
    .find((item) => item.firstElementChild?.firstElementChild?.textContent === name);
  if (!match) throw new Error(`No entry named ${name}`);
  return match;
}

async function openDetails(name: string) {
  fireEvent.click(within(await entry(name)).getByRole('button', { name: 'Details' }));
  return await screen.findByRole('dialog');
}

describe('the WAGO add page', () => {
  it('waits for the controllers, then says that nothing is waiting', async () => {
    api.listControllers.mockReturnValue(new Promise(() => undefined));
    api.listCommissioningSessions.mockResolvedValue([]);
    const { unmount } = render(
      <Providers>
        <WagoAddController onAdded={vi.fn()} onCancel={vi.fn()} />
      </Providers>,
    );
    expect(screen.queryByText(/No setups in progress/)).toBeNull();
    unmount();
    client.clear();
    mount([], []);
    expect(await screen.findByText('No setups in progress and no controllers waiting for enrollment.')).toBeTruthy();
  });

  it('shows only the error, with a retry, when the controllers could not be loaded', async () => {
    api.listControllers.mockRejectedValue(new Error('Controller list unavailable'));
    api.listCommissioningSessions.mockResolvedValue([]);
    render(
      <Providers>
        <WagoAddController onAdded={vi.fn()} onCancel={vi.fn()} />
      </Providers>,
    );
    expect(await screen.findByText('The waiting controllers and setups could not be loaded')).toBeTruthy();
    expect(screen.getByText('Controller list unavailable')).toBeTruthy();
    expect(screen.queryByText(/No setups in progress/)).toBeNull();
    api.listControllers.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No setups in progress and no controllers waiting for enrollment.')).toBeTruthy();
    expect(screen.queryByText('The waiting controllers and setups could not be loaded')).toBeNull();
  });

  it('counts a failed setups request as a load error and retries only that request', async () => {
    api.listControllers.mockResolvedValue([]);
    api.listCommissioningSessions.mockRejectedValue(new Error('Sessions unavailable'));
    render(
      <Providers>
        <WagoAddController onAdded={vi.fn()} onCancel={vi.fn()} />
      </Providers>,
    );
    expect(await screen.findByText('Sessions unavailable')).toBeTruthy();
    expect(screen.queryByText(/No setups in progress/)).toBeNull();
    api.listCommissioningSessions.mockResolvedValue([]);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No setups in progress and no controllers waiting for enrollment.')).toBeTruthy();
    expect(api.listControllers).toHaveBeenCalledTimes(1);
  });

  it('keeps the old list and warns that it may be out of date when a refresh fails', async () => {
    mount([reported], []);
    await entry('cc100-new');
    api.listCommissioningSessions.mockRejectedValue(new Error('Sessions unavailable'));
    await client.refetchQueries();
    expect(await screen.findByText('The list could not be refreshed and may be out of date.')).toBeTruthy();
    await entry('cc100-new');
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.queryByText('The waiting controllers and setups could not be loaded')).toBeNull();
  });

  it('leaves with Cancel, placed on the right like on the other add pages', async () => {
    const { onCancel, onAdded } = mount([], []);
    const cancel = await screen.findByRole('button', { name: 'Cancel' });
    expect(cancel.parentElement?.className).toContain('wg:justify-end');
    fireEvent.click(cancel);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(onAdded).not.toHaveBeenCalled();
  });

  it('lists only controllers that are not devices yet and setups that have no controller', async () => {
    const enrolled = { ...controller, id: 2, hardwareId: 'cc100-enrolled', name: 'Enrolled one' };
    const running = { ...session, id: 8, hardwareId: 'cc100-setup', controllerName: 'Lab', targetHost: '10.0.0.8' };
    mount(
      [enrolled, reported],
      [
        { ...running, state: 'awaiting_delivery' },
        { ...session, id: 9, hardwareId: 'cc100-done', state: 'completed' },
        { ...session, id: 10, hardwareId: 'cc100-cancelled', state: 'revoked' },
      ],
    );
    expect(within(await entry('cc100-new')).getByRole('button', { name: 'Enroll' })).toBeTruthy();
    expect(within(await entry('Lab')).getByText('10.0.0.8')).toBeTruthy();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByText('Enrolled one')).toBeNull();
    expect(screen.queryByText('cc100-done')).toBeNull();
    expect(screen.queryByText('cc100-cancelled')).toBeNull();
  });

  it('can change between no entries and entries without changing hook order', async () => {
    const view = mount([], []);
    expect(await screen.findByText(/No setups in progress/)).toBeTruthy();
    api.listControllers.mockResolvedValue([reported]);
    await client.invalidateQueries({ queryKey: ['wago', 'controllers'] });
    expect(await entry('cc100-new')).toBeTruthy();
    api.listControllers.mockResolvedValue([]);
    await client.invalidateQueries({ queryKey: ['wago', 'controllers'] });
    expect(await screen.findByText(/No setups in progress/)).toBeTruthy();
    view.unmount();
  });
});

describe('claim, then commission', () => {
  it('enrolls a controller that reported itself and opens it as a device', async () => {
    api.claimController.mockResolvedValue(undefined);
    const { onAdded } = mount([reported], []);
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }));
    expect(screen.getByRole('heading', { name: 'Enroll controller' })).toBeTruthy();
    fireEvent.change(screen.getByRole('textbox', { name: 'Controller name' }), { target: { value: 'Workshop' } });
    fireEvent.change(screen.getByRole('textbox', { name: 'Physical pairing code or fingerprint' }), {
      target: { value: 'SHA256:pairing' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Verify and enroll' }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith('4'));
    expect(api.claimController).toHaveBeenCalledWith(4, { name: 'Workshop', verifier: 'SHA256:pairing' });
  });

  it('returns from the claim form to the list without enrolling', async () => {
    const { onAdded, onCancel } = mount([reported], []);
    fireEvent.click(await screen.findByRole('button', { name: 'Enroll' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(await entry('cc100-new')).toBeTruthy();
    expect(api.claimController).not.toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
    expect(onCancel).not.toHaveBeenCalled();
  });

  it('commissions a new controller and opens it as a device when the setup finishes', async () => {
    const { onAdded } = mount([], []);
    fireEvent.click(await screen.findByRole('button', { name: 'Commission a new controller' }));
    expect(screen.getByText('New commissioning')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Finish commissioning' }));
    expect(onAdded).toHaveBeenCalledWith('9');
    expect(screen.queryByRole('region', { name: 'Commissioning' })).toBeNull();
  });

  it('continues a setup in progress and follows it as it progresses', async () => {
    const pending = {
      ...session,
      id: 8,
      hardwareId: 'cc100-setup',
      state: 'awaiting_delivery',
    } as CommissioningSession;
    mount([], [pending]);
    fireEvent.click(await screen.findByRole('button', { name: 'Continue setup' }));
    expect(screen.getByText('Commissioning session 8 awaiting_delivery')).toBeTruthy();
    api.listCommissioningSessions.mockResolvedValue([{ ...pending, state: 'delivering' }]);
    await client.invalidateQueries({ queryKey: ['wago', 'commissioning-sessions'] });
    expect(await screen.findByText('Commissioning session 8 delivering')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Close commissioning' }));
    expect(screen.queryByRole('region', { name: 'Commissioning' })).toBeNull();
    api.listCommissioningSessions.mockResolvedValue([{ ...pending, state: 'awaiting_discovery' }]);
    await client.invalidateQueries({ queryKey: ['wago', 'commissioning-sessions'] });
    fireEvent.click(await screen.findByRole('button', { name: 'Setup progress' }));
    expect(screen.getByText('Commissioning session 8 awaiting_discovery')).toBeTruthy();
  });

  it('uses German labels', async () => {
    useTranslationState.setState({ language: 'de' });
    mount([reported], []);
    expect(await screen.findByRole('button', { name: 'Registrieren' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Abbrechen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Neuen Controller in Betrieb nehmen' })).toBeTruthy();
    expect(screen.getByText('Laufende Einrichtungen und wartende Controller')).toBeTruthy();
  });
});

describe('details of a pending entry', () => {
  it('resumes an unfinished enrollment from the details drawer', async () => {
    const pending = { ...session, state: 'awaiting_delivery' } as CommissioningSession;
    mount([], [pending]);
    const drawer = await openDetails('fixture');
    expect(within(drawer).queryByRole('button', { name: 'Remove' })).toBeNull();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Setup progress' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByText('Commissioning session 7 awaiting_delivery')).toBeTruthy();
    expect(api.removeController).not.toHaveBeenCalled();
  });

  it('keeps administrator recovery available for a removed controller session', async () => {
    api.getManagedAccessStatus.mockResolvedValue({
      management: 'retired',
      sessionId: 7,
      update: null,
      physicalQualification: 'unverified',
    });
    mount([], [{ ...session, state: 'revoked', managedAccessAvailable: true }]);
    expect(await screen.findByText('Recovery available')).toBeTruthy();
    expect(screen.queryByText('Setting up')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Setup progress' })).toBeNull();
    expect(api.getManagedAccessStatus).not.toHaveBeenCalled();
    const drawer = await openDetails('fixture');
    expect(await within(drawer).findByText('Automatic management retired')).toBeTruthy();
    expect(api.getManagedAccessStatus).toHaveBeenCalledWith(7);
    expect(api.getRootRecoveryPassword).not.toHaveBeenCalled();
    fireEvent.click(within(drawer).getByRole('button', { name: 'Recovery tools' }));
    expect(within(drawer).getByRole('button', { name: 'Reveal root password (audited)' })).toBeTruthy();
  });

  it('marks a setup with a saved failure as needing attention and shows the failure', async () => {
    mount([], [{ ...session, state: 'delivery_failed', failureReason: 'Commissioning was interrupted.' }]);
    expect(await screen.findByText('Needs attention')).toBeTruthy();
    const drawer = await openDetails('fixture');
    expect(within(drawer).getByText('Commissioning was interrupted.')).toBeTruthy();
  });

  it.each([
    ['while it is repeated by itself', 60_000, 'Setting up'],
    ['once the enrollment has expired', -1000, 'Needs attention'],
  ])('labels a failed automatic claim %s', async (_case, left, label) => {
    const enrollmentExpiresAt = new Date(Date.now() + left).toISOString();
    const failureReason = 'Automatic claim failed.';
    // The controller announced itself before the claim failed.
    mount(
      [{ ...reported, hardwareId: session.hardwareId }],
      [{ ...session, state: 'awaiting_discovery', failureReason, enrollmentExpiresAt }],
    );
    expect(await screen.findByText(label)).toBeTruthy();
  });

  it('asks for attention when the enrollment expired before the controller connected', async () => {
    mount([], [{ ...session, state: 'awaiting_discovery', enrollmentExpiresAt: new Date(0).toISOString() }]);
    expect(await screen.findByText('Needs attention')).toBeTruthy();
  });

  it('keeps session recovery reachable for a controller that is not enrolled yet', async () => {
    api.getManagedAccessStatus.mockResolvedValue({ management: 'recovery_required', sessionId: 7, update: null });
    mount([{ ...controller, trustState: 'untrusted' }], [{ ...session, managedAccessAvailable: true }]);
    expect(await screen.findByText('Setting up')).toBeTruthy();
    const drawer = await openDetails('Fixture');
    expect(await within(drawer).findByText('Managed SSH needs attention')).toBeTruthy();
    expect(api.getManagedAccessStatus).toHaveBeenCalledWith(7);
    expect(api.getRuntimeUpdateStatus).not.toHaveBeenCalled();
    expect(within(drawer).queryByRole('button', { name: 'Force delete' })).toBeNull();
  });

  it('removes a controller that was never enrolled without touching the CC100, then closes the drawer', async () => {
    api.removeController.mockResolvedValue(undefined);
    mount([reported], []);
    const drawer = await openDetails('cc100-new');
    expect(within(drawer).getByRole('heading', { name: 'cc100-new' })).toBeTruthy();
    // The status chip and the trust row both read "Not enrolled".
    expect(within(drawer).getAllByText('Not enrolled')).toHaveLength(2);
    fireEvent.click(within(drawer).getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText(/never claimed\. Nothing is changed on the CC100/)).toBeTruthy();
    expect(useDevicesGetFlows).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledWith(4, false));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('closes the drawer with its close button', async () => {
    mount([reported], []);
    const drawer = await openDetails('cc100-new');
    fireEvent.click(within(drawer).getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
