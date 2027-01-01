import { EventEmitter } from 'events';
import { createHash } from 'crypto';
import { mkdtempSync, readFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { app, ipcMain } from 'electron';
import { CompanionWsClient } from '@attraccess/companion-ws-client';
import { state } from './state';
import { setupAppMenu } from './app-menu';
import { osAdapter } from './platform-adapter';
import { clearCredentials, loadCredentials, loadPin, saveCredentials } from './keychain';
import { openWizardWindow } from './wizard-window';
import { showKioskOverlay, hideKioskOverlay, openKiosk, reloadKiosk } from './kiosk';
import { startIdleDetection } from './idle-detection';
import { handleUpdateOffer } from './updater';
import { startForegroundAppMonitoring, stopForegroundAppMonitoring } from './foreground-app';
import { startUsbDevicesMonitoring, stopUsbDevicesMonitoring } from './usb-devices';
const mockUserData = mkdtempSync(join(tmpdir(), 'companion-'));
afterAll(() => rmSync(mockUserData, { recursive: true }));
jest.mock('electron', () => ({
  app: {
    whenReady: jest.fn(() => ({ then: jest.fn() })),
    on: jest.fn(),
    getLocale: () => 'en-US',
    getVersion: () => '1.0.0',
    getPath: () => mockUserData,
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
    repairStartupEntry: jest.fn(),
    applyUpdate: jest.fn(),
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
    sendPinEvent: jest.fn(),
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
    wsConnected: false,
    mainWindow: null,
    authenticatedPayload: null,
    allowQuit: false,
    kioskLocked: false,
    adminOverride: false,
    serverLocked: false,
    pinVerified: false,
    permissionWatch: undefined,
    tray: { setToolTip: jest.fn() },
  });
  jest.mocked(osAdapter.permissionsStatus).mockReturnValue({ needed: false, accessibility: true });
  jest.mocked(osAdapter.installStartupEntry).mockResolvedValue(undefined);
  jest.mocked(osAdapter.repairStartupEntry as jest.Mock).mockResolvedValue(undefined);
  jest.mocked(osAdapter.applyUpdate).mockResolvedValue(undefined);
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
it.each([
  ['a registered PC, even while it cannot connect', { id: 4, token: 't', serverUrl: 'https://workspace.test' }, 1],
  ['a PC that was never registered', null, 0],
])('repairs the startup entry of %s', async (_case, creds, calls) => {
  jest.mocked(loadCredentials).mockResolvedValue(creds);
  jest.mocked(osAdapter.repairStartupEntry as jest.Mock).mockRejectedValue(new Error('read-only home'));
  const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  await ready();
  await tick();
  expect(osAdapter.repairStartupEntry).toHaveBeenCalledTimes(calls);
  expect(warn).toHaveBeenCalledTimes(calls);
  warn.mockRestore();
  expect(openWizardWindow).toHaveBeenCalled();
});
it('stops both metrics watchers before it starts either again, so that a changed setting reaches the adapter', async () => {
  (await register()).emit('connected');
  jest.mocked(startForegroundAppMonitoring).mockClear();
  jest.mocked(startUsbDevicesMonitoring).mockClear();
  state.settings = { idleTimeoutMinutes: 15, foregroundApp: true, usbDevices: true };
  handlers.get('save-settings')?.(null, { idleTimeoutMinutes: 15, foregroundApp: false, usbDevices: true });
  const order = [
    stopForegroundAppMonitoring,
    stopUsbDevicesMonitoring,
    startForegroundAppMonitoring,
    startUsbDevicesMonitoring,
  ].map((mock) => jest.mocked(mock).mock.invocationCallOrder[0]);
  expect(order).toEqual([...order].sort((a, b) => a - b));
});
it('starts no watcher when settings are saved without a connection', async () => {
  const socket = await register();
  socket.emit('disconnected');
  handlers.get('save-settings')?.(null, { idleTimeoutMinutes: 5, foregroundApp: true, usbDevices: true });
  for (const start of [startIdleDetection, startForegroundAppMonitoring, startUsbDevicesMonitoring])
    expect(start).not.toHaveBeenCalled();
});
it('leaves the open program watcher running when its setting did not change', async () => {
  (await register()).emit('connected');
  jest.mocked(startForegroundAppMonitoring).mockClear();
  jest.mocked(startUsbDevicesMonitoring).mockClear();
  state.settings = { idleTimeoutMinutes: 15, foregroundApp: true, usbDevices: true };
  handlers.get('save-settings')?.(null, { idleTimeoutMinutes: 5, foregroundApp: true, usbDevices: false });
  expect(stopForegroundAppMonitoring).not.toHaveBeenCalled();
  expect(stopUsbDevicesMonitoring).toHaveBeenCalledTimes(1);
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

describe('a registered PC whose permission is missing at start', () => {
  const creds = { id: 4, token: 'fixture-token', serverUrl: 'https://workspace.test' };
  const window = () => ({ close: jest.fn(), webContents: { send: jest.fn() } });
  const permission = (granted: boolean) =>
    jest.mocked(osAdapter.permissionsStatus).mockReturnValue({ needed: true, accessibility: granted });

  async function start(pinHash: string | null) {
    jest.useFakeTimers();
    jest.mocked(loadCredentials).mockResolvedValue(creds);
    jest.mocked(loadPin).mockResolvedValue(pinHash);
    permission(false);
    await ready();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(openWizardWindow).toHaveBeenCalled();
    expect(CompanionWsClient).not.toHaveBeenCalled();
  }
  afterEach(() => jest.useRealTimers());

  it('connects once the permission is granted and closes the setup window', async () => {
    await start('hash');
    const open = window();
    state.mainWindow = open as unknown as typeof state.mainWindow;
    permission(true);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(CompanionWsClient).toHaveBeenCalledTimes(1);
    expect(CompanionWsClient).toHaveBeenCalledWith(creds.serverUrl);
    expect(open.close).toHaveBeenCalledTimes(1);
    state.pinVerified = true;
    await handlers.get('save-pin')?.(undefined, '5678');
    expect(CompanionWsClient).toHaveBeenCalledTimes(1);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('connects when the setup window was closed before the permission was granted', async () => {
    await start('hash');
    state.mainWindow = null;
    permission(true);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(CompanionWsClient).toHaveBeenCalledTimes(1);
  });

  it('waits for the PIN when none is set', async () => {
    await start(null);
    permission(true);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(CompanionWsClient).not.toHaveBeenCalled();
    const open = window();
    state.mainWindow = open as unknown as typeof state.mainWindow;
    await handlers.get('save-pin')?.(undefined, '1234');
    expect(CompanionWsClient).toHaveBeenCalledTimes(1);
    expect(open.close).toHaveBeenCalledTimes(1);
  });

  it('does not connect from the first PIN while the permission is still missing', async () => {
    await start(null);
    await handlers.get('save-pin')?.(undefined, '1234');
    expect(CompanionWsClient).not.toHaveBeenCalled();
    permission(true);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(CompanionWsClient).toHaveBeenCalledTimes(1);
  });
});

it('changes the registration and the PIN of a registered PC only after that PIN was entered', async () => {
  const creds = { id: 4, token: 'fixture-token', serverUrl: 'https://workspace.test' };
  Object.assign(state, { creds, pinHash: createHash('sha256').update('1234').digest('hex') });
  const { pinHash } = state;
  expect(await handlers.get('disconnect')?.()).toEqual({ status: 'pin-required' });
  await expect(handlers.get('save-pin')?.(undefined, '5678')).rejects.toThrow('pin-required');
  await expect(handlers.get('register')?.(undefined, creds.serverUrl)).rejects.toThrow('pin-required');
  expect(state.pinHash).toBe(pinHash);
  expect(CompanionWsClient).not.toHaveBeenCalled();
  await handlers.get('verify-pin')?.(undefined, '0000');
  expect(await handlers.get('disconnect')?.()).toEqual({ status: 'pin-required' });
  expect(state.creds).toEqual(creds);
  expect(clearCredentials).not.toHaveBeenCalled();
  jest.useFakeTimers();
  jest.advanceTimersByTime(60_000); // past the delay after a wrong PIN
  await handlers.get('verify-pin')?.(undefined, '1234');
  jest.useRealTimers();
  expect(await handlers.get('disconnect')?.(undefined, true)).toEqual({ status: 'done' });
  expect(clearCredentials).toHaveBeenCalledTimes(1);
  expect(state.creds).toBeNull();
});

describe('what a person does with the PIN', () => {
  const PIN = 'geheim-4711';
  const pinHash = createHash('sha256').update(PIN).digest('hex');
  type Event = { id: string; kind: string; succeeded: boolean };
  let socket: ReturnType<typeof makeSocket>;
  const call = (name: string, ...args: unknown[]) => handlers.get(name)?.(undefined, ...args);
  const sent = () => jest.mocked(socket.sendPinEvent).mock.calls.map(([event]) => event as Event);
  /** The server confirms everything at once. */
  const confirm = () =>
    socket.sendPinEvent.mockImplementation(
      (event: Event) =>
        void Promise.resolve().then(() =>
          socket.emit('pin_event_answer', { id: event.id, status: 'recorded', photos: false }),
        ),
    );
  const signIn = (more = {}) =>
    socket.emit('authenticated', { deviceId: 4, name: 'PC', resources: [], locked: false, pinEvents: true, ...more });

  beforeEach(async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    rmSync(join(mockUserData, 'pin-events.json'), { force: true });
    jest.mocked(loadCredentials).mockResolvedValue({ id: 4, token: 't', serverUrl: `https://${Math.random()}.test` });
    jest.mocked(loadPin).mockResolvedValue(pinHash);
    await ready();
    socket = jest.mocked(CompanionWsClient).mock.results.at(-1)?.value as ReturnType<typeof makeSocket>;
    await jest.advanceTimersByTimeAsync(60_000); // past the pause of an earlier test
    await call('verify-pin', PIN);
    signIn();
    confirm();
    await jest.advanceTimersByTimeAsync(1000);
    socket.sendPinEvent.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('is told once per try, with the number of wrong ones, and not during the pause', async () => {
    state.pinPurpose = 'quit';
    await call('verify-pin', 'nein-1');
    await call('verify-pin', 'nein-2'); // Not checked.
    await jest.advanceTimersByTimeAsync(2000);
    await call('verify-pin', 'nein-3');
    await jest.advanceTimersByTimeAsync(5000);
    await call('verify-pin', PIN);
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent()).toEqual([
      expect.objectContaining({ kind: 'pin_entered', succeeded: false, purpose: 'quit', wrongTries: 1 }),
      expect.objectContaining({ kind: 'pin_entered', succeeded: false, purpose: 'quit', wrongTries: 2 }),
      expect.objectContaining({ kind: 'pin_entered', succeeded: true, purpose: 'quit' }),
    ]);
  });

  it('is told for the override, handing back, a new PIN and quitting, and never holds a PIN', async () => {
    await call('enable-admin-override', PIN);
    state.onAdminOverrideDisable?.();
    state.pinVerified = true;
    await call('save-pin', 'neu-0815');
    const quitting = call('confirm-quit');
    await jest.advanceTimersByTimeAsync(1000);
    await quitting;
    await jest.advanceTimersByTimeAsync(1000);
    expect(app.quit).toHaveBeenCalledTimes(1);
    expect(sent().map(({ kind }) => kind)).toEqual([
      'pin_entered',
      'pin_opened',
      'pin_handed_back',
      'pin_changed',
      'pin_quit',
    ]);
    const everything = JSON.stringify([
      sent(),
      readFileSync(join(mockUserData, 'pin-events.json'), 'utf8'),
      jest.mocked(console.warn).mock.calls,
    ]);
    for (const secret of [PIN, 'neu-0815', pinHash, 'ength', 'ash']) expect(everything).not.toContain(secret);
  });

  it('is kept for later while the server is an older one, and quitting does not wait', async () => {
    socket.emit('disconnected');
    signIn({ pinEvents: undefined });
    await call('verify-pin', PIN);
    await jest.advanceTimersByTimeAsync(60_000);
    expect(sent()).toEqual([]);
    await call('confirm-quit');
    expect(app.quit).toHaveBeenCalledTimes(1);
    signIn();
    await jest.advanceTimersByTimeAsync(1000);
    expect(sent().map(({ kind }) => kind)).toEqual(['pin_entered', 'pin_quit']);
  });

  it('is sent before the PC forgets its registration, or the person agrees to lose it', async () => {
    state.pinVerified = true;
    socket.emit('disconnected');
    await call('verify-pin', PIN);
    expect(await call('disconnect', false)).toEqual({ status: 'unsent', count: 2 });
    expect(state.creds).not.toBeNull();
    signIn();
    const done = call('disconnect', false);
    await jest.advanceTimersByTimeAsync(2000);
    expect(await done).toEqual({ status: 'done' });
    expect(sent().map(({ kind }) => kind)).toEqual(['pin_entered', 'set_up_again']);
    expect(() => readFileSync(join(mockUserData, 'pin-events.json'))).toThrow();
  });

  it('is recorded once for a double press, and not at all for an empty PIN', async () => {
    expect(await call('verify-pin', '')).toBe(false);
    const quitting = [call('confirm-quit'), call('confirm-quit')];
    await jest.advanceTimersByTimeAsync(1000);
    await Promise.all(quitting);
    expect(sent().map(({ kind }) => kind)).toEqual(['pin_quit']);
    expect(app.quit).toHaveBeenCalledTimes(1);
  });

  it('is not held up by an earlier connection that closes late', async () => {
    const earlier = socket;
    state.pinVerified = true;
    await call('register', 'https://workspace.test');
    socket = jest.mocked(CompanionWsClient).mock.results.at(-1)?.value as ReturnType<typeof makeSocket>;
    expect(socket).not.toBe(earlier);
    socket.emit('connected');
    earlier.emit('disconnected');
    expect(state.wsConnected).toBe(true);
    socket.emit('disconnected');
    expect(state.wsConnected).toBe(false);
  });

  it('warns that even the entry about disconnecting is lost without a connection', async () => {
    socket.emit('disconnected');
    state.pinVerified = true;
    expect(await call('disconnect', false)).toEqual({ status: 'unsent', count: 1 });
    expect(state.creds).not.toBeNull();
  });

  it('is lost when the person agrees without a connection', async () => {
    socket.emit('disconnected');
    await call('verify-pin', PIN);
    expect(await call('disconnect', true)).toEqual({ status: 'done' });
    expect(state.creds).toBeNull();
    expect(sent()).toEqual([]);
  });
});
