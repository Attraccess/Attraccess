import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ControllerRemovedPage } from '../controllers/ControllerRemovedPage';
import { createQueryClient, resetWagoApi, wagoApi as api } from './wagoController.test-fixture';
import { mountCard } from './controllerCard.test-fixture';
import { REMOVAL_BUSY } from '../../../shared/management';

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

async function confirmRemoval() {
  fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
  const confirm = await screen.findByRole('alertdialog');
  fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
  return confirm;
}

describe('removal', () => {
  it('removes a controller only after confirming, then returns to the device list', async () => {
    await mountCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(within(confirm).getByText('Remove Fixture from Attraccess?')).toBeTruthy();
    expect(api.removeController).not.toHaveBeenCalled();
    fireEvent.click(within(confirm).getByRole('button', { name: 'Remove controller' }));
    await waitFor(() => expect(api.removeController).toHaveBeenCalledWith(1, false));
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/devices'));
  });

  it('leaves for the page that names the MQTT logins that still work', async () => {
    const logins = [{ server: 'Workshop MQTT', username: 'wago-controller-fixture' }];
    api.removeController.mockResolvedValue({ leftoverLogins: logins });
    await mountCard(client);
    await confirmRemoval();
    await waitFor(() => expect(navigate).toHaveBeenCalledWith('/wago/removed', { state: { logins } }));
  });

  it('names those logins there and goes on to the device list', async () => {
    const logins = [{ server: 'Workshop MQTT', username: 'wago-controller-fixture' }];
    render(
      <MemoryRouter initialEntries={[{ pathname: '/wago/removed', state: { logins } }]}>
        <ControllerRemovedPage />
      </MemoryRouter>,
    );
    const notice = await screen.findByRole('alertdialog', { name: 'Delete these MQTT logins by hand' });
    expect(within(notice).getByText('“wago-controller-fixture” on “Workshop MQTT”')).toBeTruthy();
    fireEvent.click(within(notice).getByRole('button', { name: 'Close' }));
    expect(navigate).toHaveBeenCalledWith('/devices', { replace: true });
  });

  it('names the flows that use the controller before removing it', async () => {
    useDevicesGetFlows.mockReturnValue({
      data: { flows: [{ id: 3, name: 'Power', enabled: true, stopped: false, resourceId: 5, resourceName: 'Laser' }] },
    });
    await mountCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirm = await screen.findByRole('alertdialog');
    expect(await within(confirm).findByText('Power (Laser)')).toBeTruthy();
  });

  it('keeps the confirmation open on failure and then offers force delete', async () => {
    api.removeController.mockRejectedValueOnce(new Error('Removal stopped.'));
    await mountCard(client);
    expect(screen.queryByRole('button', { name: 'Force delete' })).toBeNull();
    const confirm = await confirmRemoval();
    expect((await within(confirm).findByRole('alert')).textContent).toContain('Removal stopped.');
    fireEvent.click(within(confirm).getByRole('button', { name: 'Keep controller' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    fireEvent.click(screen.getByRole('button', { name: 'Force delete' }));
    const force = await screen.findByRole('alertdialog', { name: 'Delete without cleaning up the CC100?' });
    fireEvent.click(within(force).getByRole('button', { name: 'Force delete' }));
    await waitFor(() => expect(api.removeController).toHaveBeenLastCalledWith(1, true));
  });

  it('does not offer force delete when the server refused the user', async () => {
    api.removeController.mockRejectedValue(new PluginApiError('Insufficient permissions', 403));
    await mountCard(client);
    const confirm = await confirmRemoval();
    await within(confirm).findByText('Insufficient permissions');
    expect(screen.queryByRole('button', { name: 'Force delete', hidden: true })).toBeNull();
  });

  it.each(Object.values(REMOVAL_BUSY))('does not offer force delete while the controller is busy: %s', async (busy) => {
    api.removeController.mockRejectedValue(new PluginApiError(busy, 409));
    await mountCard(client);
    const confirm = await confirmRemoval();
    await within(confirm).findByText(busy);
    expect(screen.queryByRole('button', { name: 'Force delete', hidden: true })).toBeNull();
  });
});
