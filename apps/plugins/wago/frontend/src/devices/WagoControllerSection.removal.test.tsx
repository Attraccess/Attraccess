import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { QueryClient } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient, resetWagoApi, wagoApi as api } from './wagoController.test-fixture';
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

  it('names the MQTT login that still works before leaving the page', async () => {
    api.removeController.mockResolvedValue({
      leftoverLogins: [{ server: 'Workshop MQTT', username: 'wago-controller-fixture' }],
    });
    await mountCard(client);
    api.listControllers.mockResolvedValue([]);
    await confirmRemoval();
    const notice = await screen.findByRole('alertdialog', { name: 'Delete these MQTT logins by hand' });
    expect(within(notice).getByText('“wago-controller-fixture” on “Workshop MQTT”')).toBeTruthy();
    expect(navigate).not.toHaveBeenCalled();
    fireEvent.click(within(notice).getByRole('button', { name: 'Close' }));
    expect(navigate).toHaveBeenCalledWith('/devices');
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
});
