import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClientProvider, type QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CommissioningSession, WagoController } from '../api/client';
import {
  controller,
  createQueryClient,
  resetWagoApi,
  revealPassword,
  session,
  verified,
  wagoApi as api,
} from './wagoController.test-fixture';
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

const refreshRuntimeStatus = () => client.invalidateQueries({ queryKey: ['wago', 'runtime-update', 1, null] });

describe('the controller card', () => {
  it('waits for the controller list and says when the controller is gone or the list failed', async () => {
    api.listControllers.mockReturnValue(new Promise(() => undefined));
    api.listCommissioningSessions.mockResolvedValue([]);
    const { unmount } = render(
      <Providers>
        <WagoControllerSection deviceId="1" />
      </Providers>,
    );
    expect(screen.queryByRole('button', { name: 'Remove' })).toBeNull();
    unmount();
    client.clear();
    api.listControllers.mockResolvedValue([{ ...controller, id: 2 }]);
    const missing = render(
      <Providers>
        <WagoControllerSection deviceId="1" />
      </Providers>,
    );
    expect(await screen.findByText('This controller is no longer available.')).toBeTruthy();
    missing.unmount();
    client.clear();
    api.listControllers.mockRejectedValue(new Error('Controller list unavailable'));
    render(
      <Providers>
        <WagoControllerSection deviceId="1" />
      </Providers>,
    );
    expect(await screen.findByText('Controller list unavailable')).toBeTruthy();
  });

  it('hides "Setup progress" once enrollment is verified, keeping the runtime information', async () => {
    await mount();
    expect(await screen.findByText('Setup complete')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Setup progress' })).toBeNull();
    expect(screen.getByText('Enrolled')).toBeTruthy();
    expect(screen.getByText('fixture')).toBeTruthy();
  });

  it('opens the setup progress while enrollment is still being checked and follows the live setup', async () => {
    api.getCommissioningVerification.mockResolvedValue({ ...verified, enrollmentRevoked: false });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Setup progress' }));
    expect(screen.getByText('Commissioning awaiting_verification')).toBeTruthy();
    api.listCommissioningSessions.mockResolvedValue([{ ...session, state: 'completed' }]);
    await client.invalidateQueries({ queryKey: ['wago', 'commissioning-sessions'] });
    expect(await screen.findByText('Commissioning completed')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Finish commissioning' }));
    expect(navigate).toHaveBeenCalledWith('/devices/wago/1/configuration');
    expect(screen.queryByRole('region', { name: 'Commissioning' })).toBeNull();
  });

  it('explains the destructive re-enrollment required for legacy controllers', async () => {
    await mount();
    await screen.findByText('Setup complete');
    expect(await screen.findByText('Re-enrollment required')).toBeTruthy();
    expect(screen.getByText(/wipes applications, data and configuration/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Runtime updates' })).toBeNull();
  });

  it('does not ask users to resume commissioning when verified management finishes automatically', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'verified', sessionId: 7, update: null });
    await mount();
    await screen.findByText(/update access key is verified/i);
    expect(screen.queryByText(/Resume commissioning/i)).toBeNull();
    expect(screen.getByText(/automatically/i)).toBeTruthy();
    expect(screen.queryByText(/needs attention/)).toBeNull();
  });

  it('shows the saved SSH setup failure in the selected language', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'recovery_required',
      sessionId: 7,
      update: null,
      managementFailure:
        'Automatic SSH setup failed (key_commit). The update access key could not be confirmed on the controller. Another installation or supervisor check may still be running. Keep the controller connected and retry update access setup.',
    });
    await mount();
    expect(await screen.findByText(/Another installation or supervisor check may still be running/)).toBeTruthy();
    expect(screen.getByText('Needs attention')).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(
      screen.getByText(/Möglicherweise läuft noch eine Installation oder eine Prüfung der Laufzeitüberwachung/),
    ).toBeTruthy();
  });

  it('points to the Configuration tab for the configuration prerequisite and shows automatic SSH progress', async () => {
    const status = {
      management: 'verified',
      sessionId: 7,
      update: null,
      managementSetup: { state: 'waiting', reason: 'configuration' },
    };
    api.getRuntimeUpdateStatus.mockResolvedValue(status);
    await mount();
    expect(await screen.findByText(/Open the Configuration tab, review and publish/)).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText(/Öffnen Sie den Tab „Konfiguration“, prüfen und veröffentlichen Sie/)).toBeTruthy();
    expect(screen.queryByText(/Setze die Inbetriebnahme fort/)).toBeNull();
    act(() => useTranslationState.getState().setLanguage('en'));
    api.getRuntimeUpdateStatus.mockResolvedValue({
      ...status,
      managementSetup: { state: 'running', reason: 'reboot' },
    });
    await refreshRuntimeStatus();
    expect(
      await screen.findByRole('progressbar', { name: 'Rebooting the CC100 and checking secure update access…' }),
    ).toBeTruthy();
    expect(screen.queryByText(/Open the Configuration tab/)).toBeNull();
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'managed', sessionId: 7, update: null });
    await refreshRuntimeStatus();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull());
    expect(screen.queryByText(/The update access key is verified/)).toBeNull();
    expect(api.getRootRecoveryPassword).not.toHaveBeenCalled();
  });

  it('shows the specific runtime blocker when reconciliation has no update record', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      update: null,
      blocker: 'runtime_assets',
    });
    await mount();
    expect(await screen.findByText(/missing or invalid CC100 runtime assets/)).toBeTruthy();
  });

  it('shows a controller warning about an incompatible runtime and a saved setup failure', async () => {
    await mount({ ...controller, compatibilityError: 'Commissioning was interrupted.' }, [
      { ...session, failureReason: 'Commissioning was interrupted.' },
    ]);
    expect(await screen.findAllByText('Commissioning was interrupted.')).toHaveLength(2);
    const count = api.getCommissioningVerification.mock.calls.length;
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getAllByText(/Die Inbetriebnahme wurde unterbrochen/)).toHaveLength(2);
    expect(api.getCommissioningVerification.mock.calls.length).toBe(count);
  });
});

describe('runtime updates', () => {
  it('shows automatic update progress and before/after versions through completion', async () => {
    const status = {
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      runtime: {
        runningVersion: '0.1.0',
        runningImageId: 'sha256:aaaaaaaa',
        desiredVersion: '0.2.0',
        desiredImageId: 'sha256:bbbbbbbb',
      },
      update: {
        phase: 'staging',
        previousRuntimeVersion: '0.1.0',
        desiredRuntimeVersion: '0.2.0',
        previousImageId: 'sha256:aaaaaaaa',
        desiredImageId: 'sha256:bbbbbbbb',
        retryAt: 0,
      },
    };
    api.getRuntimeUpdateStatus.mockResolvedValue(status);
    await mount();
    expect(await screen.findByLabelText('Runtime v0.1.0 → v0.2.0')).toBeTruthy();
    expect(screen.getByText('Software update')).toBeTruthy();
    expect(screen.getAllByRole('progressbar').length).toBeGreaterThan(0);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText('Software-Update')).toBeTruthy();
    act(() => useTranslationState.getState().setLanguage('en'));
    api.getRuntimeUpdateStatus.mockResolvedValue({
      ...status,
      runtimeUpdateRequired: false,
      runtime: { ...status.runtime, runningVersion: '0.2.0', runningImageId: 'sha256:bbbbbbbb' },
      update: { ...status.update, phase: 'current' },
    });
    await refreshRuntimeStatus();
    expect(await screen.findByText('Runtime updated')).toBeTruthy();
    expect(screen.getByLabelText('Runtime v0.1.0 → v0.2.0')).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    // A newer server release replaces the completed transition before the next update is persisted.
    api.getRuntimeUpdateStatus.mockResolvedValue({
      ...status,
      runtimeUpdateRequired: false,
      runtime: {
        ...status.runtime,
        runningVersion: '0.2.0',
        runningImageId: 'sha256:bbbbbbbb',
        desiredVersion: '0.3.0',
        desiredImageId: 'sha256:cccccccc',
      },
      update: { ...status.update, phase: 'current' },
    });
    await refreshRuntimeStatus();
    expect(await screen.findByLabelText('Runtime v0.2.0 → v0.3.0')).toBeTruthy();
    expect(screen.queryByText('Runtime updated')).toBeNull();
    api.getRuntimeUpdateStatus.mockRejectedValue(new Error('Connection lost'));
    await refreshRuntimeStatus();
    expect(await screen.findAllByText('Status unavailable')).not.toHaveLength(0);
    expect(screen.queryByText('Runtime updated')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('distinguishes builds sharing a version and shows failures without an active progress bar', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      update: {
        phase: 'failed',
        previousRuntimeVersion: '0.1.0',
        desiredRuntimeVersion: '0.1.0',
        previousImageId: 'sha256:aaaaaaaa1234',
        desiredImageId: 'sha256:bbbbbbbb1234',
        failure: 'storage',
        storageDiagnostics: [{ path: '/var/lib', requiredKiB: 180396, availableKiB: 179724 }],
        retryAt: 0,
      },
    });
    await mount();
    expect(await screen.findByLabelText('Runtime v0.1.0 (aaaaaaaa) → v0.1.0 (bbbbbbbb)')).toBeTruthy();
    expect(await screen.findByText(/insufficient free space/)).toBeTruthy();
    expect(
      await screen.findByText('/var/lib needs 176.2 MiB; 175.5 MiB is available. At least 0.7 MiB more is needed.'),
    ).toBeTruthy();
    expect(await screen.findByText(/The previous runtime stays in service/)).toBeTruthy();
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Retry runtime update' })).toBeNull();
  });

  it('shows an understandable fallback for future unknown update failures', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      update: { phase: 'failed', failure: 'future-error', desiredImageId: 'sha256:desired', retryAt: 0 },
    });
    await mount();
    expect(await screen.findByText(/An unrecognized update failure occurred/)).toBeTruthy();
    expect(screen.queryByText(/runtimeManagement.failures.future-error/)).toBeNull();
  });

  it('translates runtime retries and recovery in place when the host language changes', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      update: { phase: 'failed', desiredImageId: 'sha256:desired', failure: 'readiness', retryAt: 0 },
    });
    await mount();
    await screen.findByText(/Last failure: readiness/);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(screen.getByText(/Letzter Fehler: Betriebsbereitschaft/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Wiederherstellungsoptionen' }));
    expect(screen.getByRole('button', { name: 'Software-Update erneut versuchen' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Root-Passwort anzeigen (protokolliert)' })).toBeTruthy();
    expect(api.getRootRecoveryPassword).not.toHaveBeenCalled();
  });

  it('withholds the runtime verified label while an enrolled controller requires an update', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      update: null,
    });
    await mount({ ...controller, connectivity: 'runtime_update' });
    expect(await screen.findAllByText('Software update')).not.toHaveLength(0);
    expect(screen.getByText('Software update pending')).toBeTruthy();
    expect(screen.queryByText('Setup complete')).toBeNull();
  });

  it('shows startup software verification without announcing or queuing an update', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      runtime: { runningVersion: '0.1.0', runningImageId: null, desiredVersion: '0.1.0', desiredImageId: 'sha256:d' },
      update: null,
    });
    await mount({ ...controller, connectivity: 'runtime_check' });
    await waitFor(() => expect(api.getRuntimeUpdateStatus).toHaveBeenCalled());
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getAllByText('Checking software').length).toBeGreaterThan(0);
    expect(screen.queryByText('Software update')).toBeNull();
    expect(screen.queryByRole('progressbar', { name: 'Update queued' })).toBeNull();
  });

  it('keeps an offline controller visibly not responding while runtime verification is pending', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      update: null,
    });
    await mount({ ...controller, connectivity: 'stale' });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText('Not responding')).toBeTruthy();
    expect(screen.queryByText('Software update')).toBeNull();
    expect(screen.queryByRole('progressbar', { name: 'Update queued' })).toBeNull();
  });

  it('keeps an offline update failure visible without replacing connectivity with the image mismatch', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      runtimeUpdateRequired: true,
      runtime: {
        runningVersion: '0.1.0',
        runningImageId: 'sha256:previous',
        desiredVersion: '0.2.0',
        desiredImageId: 'sha256:desired',
      },
      update: { phase: 'blocked', desiredImageId: 'sha256:desired', failure: 'offline' },
    });
    await mount({ ...controller, connectivity: 'stale' });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.getByText('Not responding')).toBeTruthy();
    expect(screen.queryByText('Software update')).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it.each(['failed', 'blocked', 'recovery_required'])(
    'offers a runtime retry for a managed controller in %s without retrying enrollment',
    async (phase) => {
      api.getRuntimeUpdateStatus.mockResolvedValue({
        management: 'managed',
        sessionId: 7,
        update: { phase, desiredImageId: 'sha256:desired', failure: 'readiness', retryAt: 0 },
      });
      await mount();
      fireEvent.click(await screen.findByRole('button', { name: 'Recovery tools' }));
      fireEvent.click(screen.getByRole('button', { name: 'Retry runtime update' }));
      expect(api.retryRuntimeUpdate).toHaveBeenCalledWith(1);
      expect(api.retryManagedAccess).not.toHaveBeenCalled();
    },
  );

  it('offers managed access retry for an enrollment requiring recovery', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'recovery_required', sessionId: 7, update: null });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Recovery tools' }));
    const retry = screen.getByRole('button', { name: 'Retry update access setup' });
    expect((retry as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(retry);
    expect(api.retryManagedAccess).toHaveBeenCalledWith(7);
    expect(api.retryRuntimeUpdate).not.toHaveBeenCalled();
  });
});

describe('enrollment verification', () => {
  it('does not infer enrollment verification from an online enrolled controller', async () => {
    api.getCommissioningVerification.mockResolvedValue({ ...verified, enrollmentRevoked: false });
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'managed', sessionId: 7, update: null });
    await mount();
    expect(await screen.findByText('Checking setup')).toBeTruthy();
    expect(screen.queryByText('Setup complete')).toBeNull();
    expect(await screen.findByText('Setup pending')).toBeTruthy();
  });

  it('keeps configuration pending separate from verified enrollment', async () => {
    api.getCommissioningVerification.mockResolvedValue({
      ...verified,
      configurationApplied: false,
      hardwareReadiness: 'not_ready',
    });
    await mount();
    expect(await screen.findByText('Configuration pending')).toBeTruthy();
  });

  it('withdraws cached success when verification polling fails', async () => {
    await mount();
    await screen.findByText('Setup complete');
    api.getCommissioningVerification.mockRejectedValue(new Error('offline'));
    await client.invalidateQueries({ queryKey: ['wago', 'commissioning-verification', 7] });
    expect(await screen.findAllByText('Status unavailable')).not.toHaveLength(0);
    expect(screen.queryByText('Setup complete')).toBeNull();
  });
});

describe('recovery secrets', () => {
  it('shows durable update failure and requests recovery secrets only on the explicit audited action', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      update: { phase: 'failed', desiredImageId: 'sha256:desired', failure: 'readiness', retryAt: 0 },
      physicalQualification: 'unverified',
    });
    api.getRootRecoveryPassword.mockResolvedValue({ password: 'fixture-recovery-secret' });
    await mount();
    await screen.findByText('Setup complete');
    expect(await screen.findByText(/Last failure: readiness/)).toBeTruthy();
    expect(api.getRootRecoveryPassword).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Recovery tools' }));
    await revealPassword();
    expect(await screen.findByText('fixture-recovery-secret')).toBeTruthy();
    expect(api.getRootRecoveryPassword).toHaveBeenCalledWith(7);
    fireEvent.click(screen.getByRole('button', { name: 'Hide recovery password' }));
    expect(screen.queryByText('fixture-recovery-secret')).toBeNull();
  });

  it('does not display a late recovery-secret response after the recovery section closes', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({
      management: 'managed',
      sessionId: 7,
      update: null,
      physicalQualification: 'unverified',
    });
    let finish!: (value: { password: string }) => void;
    api.getRootRecoveryPassword.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Recovery tools' }));
    await revealPassword();
    fireEvent.click(screen.getByRole('button', { name: 'Recovery tools' }));
    finish({ password: 'late-secret' });
    fireEvent.click(screen.getByRole('button', { name: 'Recovery tools' }));
    expect(await screen.findByRole('button', { name: 'Reveal root password (audited)' })).toBeTruthy();
    expect(screen.queryByText('late-secret')).toBeNull();
  });

  it('discards a recovery password response when the card is left', async () => {
    api.getRuntimeUpdateStatus.mockResolvedValue({ management: 'managed', sessionId: 7, update: null });
    let finish!: (value: { password: string }) => void;
    api.getRootRecoveryPassword.mockReturnValue(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    const view = await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Recovery tools' }));
    await revealPassword();
    view.unmount();
    finish({ password: 'late-card-secret' });
    await mount();
    fireEvent.click(await screen.findByRole('button', { name: 'Recovery tools' }));
    expect(screen.queryByText('late-card-secret')).toBeNull();
    expect(api.getRootRecoveryPassword).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ['751-9403', 'en', 'Controller model', 'WAGO CC100 751-9403'],
  [null, 'en', 'Controller model', 'WAGO CC100 751-9301'],
  ['751-9402', 'de', 'Steuerungsmodell', 'WAGO CC100 751-9402'],
] as const)(
  'shows the detected model %s in the controller details (%s)',
  async (controllerModel, language, label, value) => {
    await mount({ ...controller, controllerModel });
    act(() => useTranslationState.getState().setLanguage(language));
    const term = await screen.findByText(label);
    expect(term.nextElementSibling?.textContent).toBe(value);
  },
);
