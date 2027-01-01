import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WizardApp } from './WizardApp';
import type { CompanionBridge } from './types';
vi.mock('@attraccess/ui', () => ({ ThemeToggle: () => null }));
let init: Parameters<CompanionBridge['onInit']>[0];
let registered: Parameters<CompanionBridge['onRegistered']>[0];
let wsStatus: Parameters<CompanionBridge['onWsStatus']>[0];
const bridge = {
  checkHealth: vi.fn(),
  register: vi.fn(),
  getPermissions: vi.fn(),
  requestPermission: vi.fn(),
  isPinSet: vi.fn(),
  savePin: vi.fn(),
  verifyPin: vi.fn(),
  confirmQuit: vi.fn(),
  disconnect: vi.fn(),
  getSettings: vi.fn(),
  saveSettings: vi.fn(),
  enableAdminOverride: vi.fn(),
  onInit: (cb: typeof init) => {
    init = cb;
  },
  onRegistered: (cb: typeof registered) => {
    registered = cb;
  },
  onWsStatus: (cb: typeof wsStatus) => {
    wsStatus = cb;
  },
  onAuthenticated: vi.fn(),
} satisfies CompanionBridge;
beforeEach(() => {
  vi.resetAllMocks();
  window.companion = bridge;
  bridge.getSettings.mockResolvedValue({ idleTimeoutMinutes: 15, foregroundApp: true, usbDevices: true });
  bridge.getPermissions.mockResolvedValue({ needed: false, accessibility: true });
  bridge.isPinSet.mockResolvedValue(true);
  bridge.checkHealth.mockResolvedValue(true);
  bridge.disconnect.mockResolvedValue({ status: 'done' });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});
async function mount(data: Parameters<typeof init>[0] = { registered: false, connected: false }) {
  render(<WizardApp />);
  await act(async () => {
    init(data);
  });
}
it('requires a valid matching PIN before connecting a new device', async () => {
  bridge.isPinSet.mockResolvedValue(false);
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Set PIN' }));
  expect(await screen.findByText('PIN must be at least 4 characters.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  fireEvent.change(screen.getByLabelText('Confirm PIN'), { target: { value: '5678' } });
  fireEvent.click(screen.getByRole('button', { name: 'Set PIN' }));
  expect(await screen.findByText('PINs do not match.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Confirm PIN'), { target: { value: '1234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Set PIN' }));
  expect(await screen.findByLabelText('Server URL')).toBeTruthy();
  expect(bridge.savePin).toHaveBeenCalledExactlyOnceWith('1234');
});
it('validates server reachability, registers a normalized URL, and handles registration events', async () => {
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  expect(await screen.findByText('Please enter a server URL.')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Server URL'), { target: { value: 'https://workspace.test/' } });
  bridge.checkHealth.mockResolvedValueOnce(false);
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  expect(await screen.findByText('Could not reach server. Check the URL and try again.')).toBeTruthy();
  expect(bridge.register).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Connect' }));
  await waitFor(() => expect(bridge.register).toHaveBeenCalledWith('https://workspace.test'));
  act(() => wsStatus('connected'));
  expect(screen.getByText('Connected — awaiting registration…')).toBeTruthy();
  act(() => registered({ id: 7 }));
  expect(screen.getByText(/7/)).toBeTruthy();
});
it('protects settings with a PIN and saves monitoring preferences before returning to connection status', async () => {
  await mount({ requirePin: 'settings', serverUrl: 'https://workspace.test', registered: true, connected: true });
  bridge.verifyPin.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  expect(await screen.findByText('Incorrect PIN.')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Settings' }));
  fireEvent.change(screen.getByLabelText('Idle timeout (minutes, 0 = disabled)'), { target: { value: '0' } });
  fireEvent.click(screen.getByRole('switch', { name: 'Report USB device connect/disconnect to flow triggers' }));
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));
  await waitFor(() =>
    expect(bridge.saveSettings).toHaveBeenCalledWith({ idleTimeoutMinutes: 0, foregroundApp: true, usbDevices: false }),
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
  expect(bridge.disconnect).toHaveBeenCalledOnce();
});
it.each(['quit', 'admin-override'] as const)('requires main-process PIN verification for %s', async (action) => {
  await mount({ requirePin: action, registered: true, connected: true });
  bridge.verifyPin.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  bridge.enableAdminOverride.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  const name = action === 'quit' ? 'Quit' : 'Enable override';
  fireEvent.click(screen.getByRole('button', { name }));
  if (action === 'quit') {
    expect(await screen.findByText('Incorrect PIN.')).toBeTruthy();
    expect(bridge.verifyPin).toHaveBeenCalledWith('1234');
    expect(bridge.confirmQuit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect(bridge.confirmQuit).toHaveBeenCalledOnce());
  } else {
    expect(await screen.findByText('Incorrect PIN.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name }));
    await waitFor(() => expect((screen.getByLabelText('PIN') as HTMLInputElement).value).toBe(''));
    expect(bridge.enableAdminOverride).toHaveBeenCalledWith('1234');
    expect(bridge.verifyPin).not.toHaveBeenCalled();
  }
});
it('sends one try for a double press, and none for an empty field', async () => {
  await mount({ requirePin: 'quit', registered: true, connected: true });
  let finish: () => void = () => undefined;
  bridge.verifyPin.mockResolvedValue(true);
  bridge.confirmQuit.mockReturnValue(new Promise<void>((resolve) => (finish = resolve)));
  const button = screen.getByRole<HTMLButtonElement>('button', { name: 'Quit' });
  expect(button.disabled).toBe(true);
  fireEvent.click(button);
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  fireEvent.click(button);
  fireEvent.click(button);
  await waitFor(() => expect(bridge.confirmQuit).toHaveBeenCalledOnce());
  expect(button.disabled).toBe(true);
  await act(async () => finish());
  expect(bridge.verifyPin).toHaveBeenCalledExactlyOnceWith('1234');
});
it('shows the wizard in German when the main process says so', async () => {
  window.history.replaceState(null, '', '/?lang=de');
  bridge.isPinSet.mockResolvedValue(false);
  await mount();
  fireEvent.click(screen.getByRole('button', { name: 'PIN festlegen' }));
  expect(await screen.findByText('Die PIN muss mindestens 4 Zeichen lang sein.')).toBeTruthy();
  expect(screen.getByLabelText('PIN bestätigen')).toBeTruthy();
});
it('offers Disconnect only after the PIN was entered in this window', async () => {
  await mount({ serverUrl: 'https://workspace.test', registered: true, connected: false });
  expect(await screen.findByText('https://workspace.test')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Disconnect' })).toBeNull();
});
it('asks for the PIN when the main process refuses to disconnect', async () => {
  await mount({ requirePin: 'settings', serverUrl: 'https://workspace.test', registered: true, connected: true });
  bridge.verifyPin.mockResolvedValue(true);
  bridge.disconnect.mockResolvedValue({ status: 'pin-required' });
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByLabelText('PIN')).toBeTruthy();
  expect(bridge.disconnect).toHaveBeenCalledOnce();
  expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
});
it('says how many entries would be lost, and disconnects only when the person agrees', async () => {
  await mount({ requirePin: 'settings', serverUrl: 'https://workspace.test', registered: true, connected: false });
  bridge.verifyPin.mockResolvedValue(true);
  bridge.disconnect.mockResolvedValue({ status: 'unsent', count: 3 });
  fireEvent.change(screen.getByLabelText('PIN'), { target: { value: '1234' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  expect(await screen.findByText(/entries for the audit log are lost: 3,/)).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Back' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }));
  expect(bridge.disconnect).toHaveBeenLastCalledWith(false);
  bridge.disconnect.mockResolvedValue({ status: 'done' });
  fireEvent.click(await screen.findByRole('button', { name: 'Disconnect and lose them' }));
  expect(await screen.findByRole('button', { name: 'Connect' })).toBeTruthy();
  expect(bridge.disconnect).toHaveBeenLastCalledWith(true);
});
