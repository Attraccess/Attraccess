import { EventEmitter } from 'events';
import { app, ipcMain } from 'electron';
import { CompanionWsClient } from '@attraccess/companion-ws-client';
import { state } from './state';
import { setupAppMenu } from './app-menu';
import { osAdapter } from './platform-adapter';
import { loadCredentials, loadPin, saveCredentials } from './keychain';
import { openWizardWindow } from './wizard-window';
import { showKioskOverlay, hideKioskOverlay, openKiosk, reloadKiosk } from './kiosk';
import { startIdleDetection } from './idle-detection';
import { handleUpdateOffer } from './updater';
jest.mock('electron', () => ({
  app: {
    whenReady: jest.fn(() => ({ then: jest.fn() })),
    on: jest.fn(),
    getLocale: () => 'en-US',
    getVersion: () => '1.0.0',
    quit: jest.fn(),
  },
  ipcMain: { handle: jest.fn() },
}));
jest.mock('@attraccess/companion-ws-client', () => ({ CompanionWsClient: jest.fn(() => makeSocket()) }));
jest.mock('./keychain', () => ({
  loadCredentials: jest.fn(),
  loadPin: jest.fn(),
  saveCredentials: jest.fn(),
  savePin: jest.fn(),
  clearCredentials: jest.fn(),
}));
jest.mock('./platform-adapter', () => ({
  osAdapter: {
    permissionsStatus: jest.fn(),
    requestPermissions: jest.fn(),
    installStartupEntry: jest.fn().mockResolvedValue(undefined),
    updateExtension: '.bin',
  },
}));
jest.mock('./settings', () => ({
  SETTINGS_DEFAULTS: { idleTimeoutMinutes: 15, foregroundApp: true, usbDevices: true },
  loadSettings: jest.fn().mockReturnValue({ idleTimeoutMinutes: 15, foregroundApp: true, usbDevices: true }),
  saveSettings: jest.fn(),
}));
jest.mock('./idle-detection', () => ({ startIdleDetection: jest.fn(), stopIdleDetection: jest.fn() }));
jest.mock('./foreground-app', () => ({
  startForegroundAppMonitoring: jest.fn(),
  stopForegroundAppMonitoring: jest.fn(),
}));
jest.mock('./usb-devices', () => ({ startUsbDevicesMonitoring: jest.fn(), stopUsbDevicesMonitoring: jest.fn() }));
jest.mock('./kiosk', () => ({
  openKiosk: jest.fn(),
  reloadKiosk: jest.fn(),
  lockComputer: jest.fn(),
  unlockComputer: jest.fn(),
  showKioskOverlay: jest.fn(),
  hideKioskOverlay: jest.fn(),
}));
jest.mock('./updater', () => ({ handleUpdateOffer: jest.fn() }));
jest.mock('./app-menu', () => ({ setupAppMenu: jest.fn() }));
jest.mock('./tray', () => ({ setupTray: jest.fn(), setTrayState: jest.fn() }));
jest.mock('./wizard-window', () => ({ openWizardWindow: jest.fn() }));
function makeSocket() {
  return Object.assign(new EventEmitter(), {
    stop: jest.fn(),
    connect: jest.fn(),
    sendRegister: jest.fn(),
    sendAuthenticate: jest.fn(),
  });
}
let handlers: Map<string, (...args: unknown[]) => unknown>;
let lifecycle: Map<string, (...args: unknown[]) => unknown>;
let ready: () => Promise<void>;
const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
beforeAll(() => {
  require('./main');
  handlers = new Map(
    jest.mocked(ipcMain.handle).mock.calls.map(([name, handler]) => [name, handler as (...args: unknown[]) => unknown]),
  );
  lifecycle = new Map(
    jest.mocked(app.on).mock.calls.map(([name, handler]) => [name, handler as (...args: unknown[]) => unknown]),
  );
  // Read the actual promise-like object used at module initialization.
  ready = (jest.mocked(app.whenReady).mock.results[0].value as unknown as { then: jest.Mock }).then.mock.calls[0][0];
});
beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, {
    creds: null,
    pinHash: null,
    wsClient: null,
    mainWindow: null,
    authenticatedPayload: null,
    allowQuit: false,
    kioskLocked: false,
    adminOverride: false,
    serverLocked: false,
  });
  jest.mocked(osAdapter.permissionsStatus).mockReturnValue({ needed: false, accessibility: true });
  jest.mocked(osAdapter.installStartupEntry).mockResolvedValue(undefined);
  jest.mocked(loadCredentials).mockResolvedValue(null);
  jest.mocked(loadPin).mockResolvedValue(null);
});
async function register() {
  await handlers.get('register')?.(null, 'https://workspace.test');
  return jest.mocked(CompanionWsClient).mock.results.at(-1)?.value as ReturnType<typeof makeSocket>;
}
it('opens setup for missing credentials or PIN and connects only when both exist', async () => {
  await ready();
  expect(setupAppMenu).toHaveBeenCalledTimes(1);
  expect(openWizardWindow).toHaveBeenCalledTimes(1);
  expect(CompanionWsClient).not.toHaveBeenCalled();
  jest.mocked(loadCredentials).mockResolvedValue({ id: 4, token: 'fixture', serverUrl: 'https://workspace.test' });
  await ready();
  expect(openWizardWindow).toHaveBeenCalledTimes(2);
  expect(CompanionWsClient).not.toHaveBeenCalled();
  jest.mocked(loadPin).mockResolvedValue('fixture-hash');
  await ready();
  expect(CompanionWsClient).toHaveBeenCalledWith('https://workspace.test');
});
it('registers then authenticates immediately and restores the server lock state', async () => {
  const socket = await register();
  socket.emit('connected');
  expect(startIdleDetection).toHaveBeenCalled();
  socket.emit('request_authentication');
  expect(socket.sendRegister).toHaveBeenCalledTimes(1);
  socket.emit('register_response', { id: 4, token: 'fixture-token' });
  await tick();
  expect(saveCredentials).toHaveBeenCalledWith({ serverUrl: 'https://workspace.test', id: 4, token: 'fixture-token' });
  expect(socket.sendAuthenticate).toHaveBeenCalledWith(
    expect.objectContaining({ id: 4, token: 'fixture-token', appVersion: '1.0.0', updateExtension: '.bin' }),
  );
  socket.emit('authenticated', { deviceId: 4, resources: [], locked: true });
  expect(showKioskOverlay).toHaveBeenCalledTimes(1);
  socket.emit('authenticated', { deviceId: 4, resources: [], locked: false });
  expect(hideKioskOverlay).toHaveBeenCalledTimes(1);
  state.adminOverride = true;
  socket.emit('authenticated', { deviceId: 4, resources: [], locked: true });
  expect(showKioskOverlay).toHaveBeenCalledTimes(1);
  expect(state.serverLocked).toBe(true);
  socket.emit('disconnected');
  expect(state.wsConnected).toBe(false);
});
it('takes the automatic sign-out time from the server and leaves the open kiosk page alone when it changes', async () => {
  const socket = await register();
  // The page is opened with the time, so it must be known by then.
  let secondsAtOpen: number | undefined;
  jest.mocked(openKiosk).mockImplementationOnce(() => {
    secondsAtOpen = state.autoLogoffSeconds;
  });
  socket.emit('authenticated', { deviceId: 4, resources: [], locked: true, autoLogoffSeconds: 90 });
  expect(secondsAtOpen).toBe(90);
  jest.mocked(openKiosk).mockClear();
  socket.emit('auto_logoff_changed', { autoLogoffSeconds: 120 });
  expect(state.autoLogoffSeconds).toBe(120);
  expect(openKiosk).not.toHaveBeenCalled();
  expect(reloadKiosk).not.toHaveBeenCalled();
  // An older server does not send the time.
  socket.emit('authenticated', { deviceId: 4, resources: [], locked: true });
  expect(state.autoLogoffSeconds).toBe(30);
});
it('passes an update offer on with the server the app is registered with', async () => {
  const socket = await register();
  const offer = { version: '1.2.3', downloadUrl: '/update.bin', signedRelease: 'token' };
  socket.emit('update_available', offer);
  expect(handleUpdateOffer).toHaveBeenCalledWith('https://workspace.test', offer);
});
it('blocks quitting a locked kiosk and requires a PIN otherwise', () => {
  const event = { preventDefault: jest.fn() };
  state.kioskLocked = true;
  lifecycle.get('before-quit')?.(event);
  expect(event.preventDefault).toHaveBeenCalledTimes(1);
  expect(openWizardWindow).not.toHaveBeenCalled();
  state.kioskLocked = false;
  state.pinHash = 'fixture';
  lifecycle.get('before-quit')?.(event);
  expect(openWizardWindow).toHaveBeenCalledWith({ requirePin: 'quit' });
  state.allowQuit = true;
  lifecycle.get('before-quit')?.(event);
  expect(hideKioskOverlay).toHaveBeenCalled();
  expect(state.allowQuit).toBe(false);
});
