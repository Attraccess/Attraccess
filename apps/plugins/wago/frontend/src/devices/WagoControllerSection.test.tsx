import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  controller,
  createQueryClient,
  management,
  resetWagoApi,
  setup,
  software,
  wagoApi as api,
} from './wagoController.test-fixture';
import { mountCard } from './controllerCard.test-fixture';

const navigate = vi.hoisted(() => vi.fn());
const useDevicesGetFlows = vi.hoisted(() => vi.fn());
vi.mock('../api/client', async () => (await import('./wagoController.test-fixture')).wagoApi);
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows }));
vi.mock('react-router-dom', async (importOriginal) => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));
vi.mock('../diagnostics/diagnostics', () => ({ useWagoDiagnostics: () => ({ data: undefined }) }));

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

describe('the controller card', () => {
  it('shows status, model with firmware, software and connection', async () => {
    await mountCard(client);
    expect(screen.getByText('Online')).toBeTruthy();
    expect(await screen.findByText('WAGO CC100 751-9301, firmware 31')).toBeTruthy();
    expect(screen.getByText('0.4.7, up to date')).toBeTruthy();
    expect(await screen.findByText('192.168.178.128 via “Workshop MQTT”')).toBeTruthy();
    for (const name of ['Change connection', 'Set up again', 'Show root password', 'Remove'])
      expect(screen.getByRole('button', { name })).toBeTruthy();
  });

  it('shows an update in progress with both versions and a progress bar', async () => {
    api.getControllerManagement.mockResolvedValue({
      ...management,
      software: { ...software, state: 'updating', running: '0.4.6', from: '0.4.6', to: '0.4.7' },
    });
    await mountCard(client);
    expect(await screen.findByText('Updating 0.4.6 → 0.4.7')).toBeTruthy();
    expect(screen.getByRole('progressbar')).toBeTruthy();
    expect(screen.getByText(/keeps working until the new version starts/)).toBeTruthy();
  });

  const failed = (restored: boolean) => ({
    ...management,
    software: {
      ...software,
      state: 'failed' as const,
      running: '0.4.6',
      from: '0.4.6',
      to: '0.4.7',
      failure: { reason: 'start-failed' as const, restored, details: 'exit 1', at: '2027-01-01T12:00:00.000Z' },
    },
  });

  it('says that the old version runs again only when confirmed, and offers to try again', async () => {
    api.getControllerManagement.mockResolvedValue(failed(true));
    await mountCard(client);
    expect(
      await screen.findByText(/did not start\. Version 0\.4\.6 is running again and the controller works\./),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Details for support' })).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Set up again' })).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(api.retryControllerSoftware).toHaveBeenCalledWith(1));
  });

  it('does not claim a running version when the controller did not confirm it', async () => {
    api.getControllerManagement.mockResolvedValue(failed(false));
    await mountCard(client);
    expect(await screen.findByText(/It is not confirmed which version is running/)).toBeTruthy();
    expect(screen.queryByText(/is running again/)).toBeNull();
  });

  it('shows a controller set up before as needing to be set up again, still removable', async () => {
    api.getControllerManagement.mockResolvedValue({ ...management, access: 'setup-required' });
    await mountCard(client);
    expect(await screen.findByText(/has to be set up again before/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Change connection' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Remove' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Set up again' }));
    expect(navigate).toHaveBeenCalledWith('/devices/new/wago?again=1&name=Fixture&address=192.168.178.128');
  });

  it('leads back to an unfinished setup instead of starting another', async () => {
    await mountCard(client, controller, [setup]);
    expect(await screen.findByText('The setup of this controller is not finished')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Set up again' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(navigate).toHaveBeenCalledWith('/devices/new/wago?setup=7');
  });

  it('shows a failed connection change and lists MQTT logins to delete by hand', async () => {
    api.getControllerManagement.mockResolvedValue({
      ...management,
      connection: {
        state: 'failed',
        failure: { mqttServerName: 'New MQTT', restored: true },
        leftoverLogins: [{ server: 'Old MQTT', username: 'wago-controller-fixture' }],
      },
    });
    await mountCard(client);
    expect(
      await screen.findByText(/could not reach “New MQTT”\. It is connected to “Workshop MQTT” again/),
    ).toBeTruthy();
    expect(screen.getByText('“wago-controller-fixture” on “Old MQTT”')).toBeTruthy();
    expect(screen.getAllByRole('button', { name: 'Change connection' })).toHaveLength(1);
  });

  it('shows the root password only after asking, and hides it again', async () => {
    api.getRootPassword.mockResolvedValue({ password: 'fixture-secret' });
    await mountCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'Show root password' }));
    const confirm = await screen.findByRole('alertdialog', { name: 'Show the root password?' });
    expect(api.getRootPassword).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Show root password' }));
    expect(await screen.findByText('fixture-secret')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Hide root password' }));
    expect(screen.queryByText('fixture-secret')).toBeNull();
  });

  it('speaks German', async () => {
    await mountCard(client);
    act(() => useTranslationState.getState().setLanguage('de'));
    expect(await screen.findByText('0.4.7, aktuell')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verbindung ändern' })).toBeTruthy();
  });
});
