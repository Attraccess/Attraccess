import { PluginApiError } from '@attraccess/plugins-frontend-sdk';
import { useTranslationState } from '@attraccess/plugins-frontend-ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WagoController } from '../api/client';
import { ControllerDetailsDrawer } from './ControllerDetailsDrawer';

const removeController = vi.hoisted(() => vi.fn());
const confirmManualRevocation = vi.hoisted(() => vi.fn());
const getControllerRemoval = vi.hoisted(() => vi.fn());
const getUpdateStatus = vi.hoisted(() => vi.fn());
vi.mock('../api/client', () => ({
  getRuntimeUpdateStatus: getUpdateStatus,
  removeController,
  confirmManualRevocation,
  getControllerRemoval,
  listMqttServers: vi.fn().mockResolvedValue([{ id: 2, name: 'Workshop broker' }]),
}));
vi.mock('@attraccess/react-query-client', () => ({ useDevicesGetFlows: () => ({ data: { flows: [] } }) }));

const controller = {
  id: 1,
  hardwareId: 'fixture',
  name: 'Fixture',
  trustState: 'claimed',
  connectivity: 'online',
  runtimeVersion: '0.1.0',
} as WagoController;
const manual = {
  manualRevocationRequired: true,
  credentials: [
    { mqttServerId: 2, username: 'wago-controller-fixture', vhost: '/' },
    { mqttServerId: 9, username: 'wago-enrollment-x', vhost: '/' },
  ],
};
const noManual = { manualRevocationRequired: false, credentials: [] };
let client: QueryClient;
const onClose = vi.fn();

beforeEach(() => {
  useTranslationState.setState({ language: 'en' });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  getControllerRemoval.mockResolvedValue(manual);
  // Without managed SSH access, force delete is offered up front.
  getUpdateStatus.mockResolvedValue({ management: 'reenrol_required', sessionId: null, update: null });
  removeController.mockResolvedValue(undefined);
  confirmManualRevocation.mockResolvedValue(undefined);
});
afterEach(() => {
  cleanup();
  client.clear();
  vi.clearAllMocks();
});

function mount() {
  render(
    <QueryClientProvider client={client}>
      <ControllerDetailsDrawer
        row={{ key: 'c1', kind: 'controller', controller, session: null }}
        onClose={onClose}
        onConfigure={vi.fn()}
        onResume={vi.fn()}
      />
    </QueryClientProvider>,
    { wrapper: MemoryRouter },
  );
}

/** Opens the Remove or the Force delete dialog. */
async function open(force: boolean) {
  const drawer = await screen.findByRole('dialog');
  fireEvent.click(await within(drawer).findByRole('button', { name: force ? 'Force delete' : 'Remove' }));
  return screen.findByRole('alertdialog');
}
const confirmButton = (dialog: HTMLElement, force: boolean) =>
  within(dialog).getByRole('button', { name: force ? 'Force delete' : 'Remove controller' });

it.each([false, true])('shows nothing extra when no manual revocation is needed (force %s)', async (force) => {
  getControllerRemoval.mockResolvedValue(noManual);
  mount();
  const dialog = await open(force);
  await waitFor(() => expect(getControllerRemoval).toHaveBeenCalledWith(1));
  expect(within(dialog).queryByRole('checkbox')).toBeNull();
  fireEvent.click(confirmButton(dialog, force));
  await waitFor(() => expect(removeController).toHaveBeenCalledWith(1, force));
  expect(confirmManualRevocation).not.toHaveBeenCalled();
});

it.each([false, true])(
  'explains what to revoke and sends no request while the box is unticked (force %s)',
  async (force) => {
    mount();
    const dialog = await open(force);
    const box = await within(dialog).findByRole('checkbox', { name: 'I revoked the credentials' });
    expect(
      within(dialog).getByText('MQTT user "wago-controller-fixture" in vhost "/" on Workshop broker'),
    ).toBeTruthy();
    expect(within(dialog).getByText('MQTT user "wago-enrollment-x" in vhost "/" on #9')).toBeTruthy();
    expect((box as HTMLInputElement).checked).toBe(false);
    fireEvent.click(confirmButton(dialog, force));
    expect((await within(dialog).findByRole('alert')).textContent).toContain(
      'Confirm that you revoked the credentials first.',
    );
    expect(removeController).not.toHaveBeenCalled();
    expect(confirmManualRevocation).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('alertdialog')).toBeTruthy();
  },
);

it.each([false, true])('removes with the confirmation when the box is ticked (force %s)', async (force) => {
  mount();
  const dialog = await open(force);
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'I revoked the credentials' }));
  fireEvent.click(confirmButton(dialog, force));
  await waitFor(() => expect(confirmManualRevocation).toHaveBeenCalledWith(1, force));
  expect(removeController).not.toHaveBeenCalled();
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

it('starts unticked again when the dialog is reopened', async () => {
  mount();
  let dialog = await open(true);
  fireEvent.click(await within(dialog).findByRole('checkbox', { name: 'I revoked the credentials' }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Keep controller' }));
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
  dialog = await open(true);
  const box = await within(dialog).findByRole('checkbox', { name: 'I revoked the credentials' });
  expect((box as HTMLInputElement).checked).toBe(false);
});

it('shows the checkbox after a plain removal is refused because the provider went away', async () => {
  getControllerRemoval.mockResolvedValue(noManual);
  removeController.mockRejectedValue(new PluginApiError('Manual credential revocation is required: Remove it.', 409));
  mount();
  const dialog = await open(true);
  await waitFor(() => expect(getControllerRemoval).toHaveBeenCalled());
  getControllerRemoval.mockResolvedValue(manual);
  fireEvent.click(confirmButton(dialog, true));
  expect(await within(dialog).findByText(/Manual credential revocation is required/)).toBeTruthy();
  expect(await within(dialog).findByRole('checkbox', { name: 'I revoked the credentials' })).toBeTruthy();
});

it('shows the German texts with the formal address', async () => {
  useTranslationState.setState({ language: 'de' });
  mount();
  const drawer = await screen.findByRole('dialog');
  fireEvent.click(await within(drawer).findByRole('button', { name: 'Löschen erzwingen' }));
  const dialog = await screen.findByRole('alertdialog');
  expect(await within(dialog).findByRole('checkbox', { name: 'Ich habe die Zugangsdaten widerrufen' })).toBeTruthy();
  expect(within(dialog).getByText(/Bevor Sie fortfahren/)).toBeTruthy();
});
