import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import type { QueryClient } from '@tanstack/react-query';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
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

const note = 'The controller restarts its software and is unavailable for a few minutes.';

async function openDialog() {
  await mountCard(client);
  await screen.findByText('192.168.178.128 via “Workshop MQTT”');
  fireEvent.click(screen.getByRole('button', { name: 'Change connection' }));
  return screen.findByRole('dialog');
}

describe('change connection', () => {
  it('starts from the current values and warns about the restart unless only the address changes', async () => {
    const dialog = await openDialog();
    const address = within(dialog).getByLabelText('IP address') as HTMLInputElement;
    expect(address.value).toBe('192.168.178.128');
    expect(within(dialog).getByText(note)).toBeTruthy();
    fireEvent.change(address, { target: { value: '192.168.178.129' } });
    expect(within(dialog).queryByText(note)).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() =>
      expect(api.changeControllerConnection).toHaveBeenCalledWith(1, { address: '192.168.178.129', mqttServerId: 1 }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('stays open and says why a change was refused', async () => {
    api.changeControllerConnection.mockRejectedValue(new Error('Another controller answers there.'));
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('Another controller answers there.');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('sends one request however often Enter is pressed', async () => {
    let finish: () => void = () => undefined;
    api.changeControllerConnection.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)));
    const dialog = await openDialog();
    const form = dialog.querySelector('form') as HTMLFormElement;
    // Twice before the dialog renders again, and once while the button shows the running request.
    act(() => {
      fireEvent.submit(form);
      fireEvent.submit(form);
    });
    await waitFor(() => expect(api.changeControllerConnection).toHaveBeenCalled());
    fireEvent.submit(form);
    await act(async () => finish());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.changeControllerConnection).toHaveBeenCalledTimes(1);
  });

  it('can be sent again after a refusal', async () => {
    api.changeControllerConnection.mockRejectedValueOnce(new Error('Another controller answers there.'));
    const dialog = await openDialog();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await within(dialog).findByRole('alert');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.changeControllerConnection).toHaveBeenCalledTimes(2);
  });

  it('cannot be saved before the MQTT servers are loaded, and loads them again after a failure', async () => {
    let fail: (error: Error) => void = () => undefined;
    api.listMqttServers.mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
    await mountCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'Change connection' }));
    const dialog = await screen.findByRole('dialog');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    expect(within(dialog).getByText('Loading the MQTT servers…')).toBeTruthy();
    expect(save.hasAttribute('disabled')).toBe(true);
    await act(async () => fail(new Error('offline')));
    expect((await within(dialog).findByRole('alert')).textContent).toContain('The MQTT servers could not be loaded.');
    fireEvent.submit(dialog.querySelector('form') as HTMLFormElement);
    expect(api.changeControllerConnection).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Try again' }));
    await waitFor(() => expect(save.hasAttribute('disabled')).toBe(false));
  });

  it('cannot be saved while the chosen MQTT server no longer exists', async () => {
    api.listMqttServers.mockResolvedValue([{ id: 2, name: 'New MQTT' }]);
    await mountCard(client);
    fireEvent.click(screen.getByRole('button', { name: 'Change connection' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('MQTT server');
    expect(within(dialog).getByRole('button', { name: 'Save' }).hasAttribute('disabled')).toBe(true);
  });
});
