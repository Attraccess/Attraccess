import {
  CompanionAuthenticatedDto,
  CompanionRegisterResponseDto,
  CompanionWsClient,
} from '@attraccess/companion-ws-client';
import { app, ipcMain } from 'electron';
import * as http from 'http';
import * as https from 'https';
import * as path from 'path';
import {
  disableAdminOverride as _disableAdminOverride,
  enableAdminOverride as _enableAdminOverride,
  handleLockPc,
  handleUnlockPc,
} from './admin-override';
import { setupAppMenu } from './app-menu';
import { autoLogoffFrom } from './auto-logoff';
import { startForegroundAppMonitoring, stopForegroundAppMonitoring } from './foreground-app';
import { startIdleDetection, stopIdleDetection } from './idle-detection';
import { clearCredentials, loadCredentials, loadPin, saveCredentials, savePin } from './keychain';
import { hideKioskOverlay, lockComputer, openKiosk, reloadKiosk, showKioskOverlay, unlockComputer } from './kiosk';
import { hashPin, verifyPinHash } from './pin';
import { PinEvents } from './pin-events';
import { osAdapter } from './platform-adapter';
import { normalizeServerUrl } from './server-url';
import { CompanionSettings, loadSettings, saveSettings, SETTINGS_DEFAULTS } from './settings';
import { state } from './state';
import { setTrayState, setupTray } from './tray';
import { handleUpdateOffer } from './updater';
import { startUsbDevicesMonitoring, stopUsbDevicesMonitoring } from './usb-devices';
import { openWizardWindow } from './wizard-window';

// ─── PIN events ───────────────────────────────────────────────────────────────

const pinEvents = new PinEvents(
  () => path.join(app.getPath('userData'), 'pin-events.json'),
  (event) => state.wsClient?.sendPinEvent(event),
);

/** How long the last events get before the app quits, and before the PC is set up again. */
const QUIT_FLUSH_MS = 1000;
const DISCONNECT_FLUSH_MS = 5000;

/** What the window is told: the PIN is wanted first, or `count` events would be lost and the person has to agree. */
type DisconnectResult = { status: 'done' | 'pin-required' } | { status: 'unsent'; count: number };

function openPinEvents(): void {
  if (state.creds?.id) pinEvents.open(`${state.creds.serverUrl}|${state.creds.id}`);
}

// ─── App lifecycle ────────────────────────────────────────────────────────────

export function allPermissionsGranted(): boolean {
  const { needed, accessibility } = osAdapter.permissionsStatus();
  return !needed || accessibility;
}

// ─── Health check ─────────────────────────────────────────────────────────────

export function checkHealth(serverUrl: string): Promise<boolean> {
  return new Promise((resolve) => {
    const url = new URL('/api/info', serverUrl);
    const mod = url.protocol === 'https:' ? https : http;
    const req = mod.get(url.toString(), (res) => {
      resolve(res.statusCode !== undefined && res.statusCode < 400);
    });
    req.on('error', () => resolve(false));
    req.setTimeout(5000, () => {
      req.destroy();
      resolve(false);
    });
  });
}

export function disableAdminOverride(): void {
  pinEvents.record({ kind: 'pin_handed_back', succeeded: true });
  _disableAdminOverride(lockComputer, setTrayState, reloadKiosk);
}

// ─── Admin override ───────────────────────────────────────────────────────────

export function enableAdminOverride(): void {
  _enableAdminOverride(unlockComputer, setTrayState);
}
// ─── PIN rate limiting ────────────────────────────────────────────────────────
// ponytail: simple exponential backoff; resets on success. Doubles up to 30s.

export let _pinFailures = 0;

export let _pinBackoffUntil = 0;

export function recordPinFailure(): void {
  _pinFailures++;
  const backoffMs = Math.min(1000 * 2 ** (_pinFailures - 1), 30_000);
  _pinBackoffUntil = Date.now() + backoffMs;
}

export function recordPinSuccess(): void {
  _pinFailures = 0;
  _pinBackoffUntil = 0;
}

export function pinAllowed(): boolean {
  return Date.now() >= _pinBackoffUntil;
}

// ─── WebSocket wiring ─────────────────────────────────────────────────────────

export function startWsClient(serverUrl: string, firstRun: boolean): void {
  state.wsClient?.stop();
  const client = new CompanionWsClient(serverUrl);
  state.wsClient = client;

  state.wsClient.on('connected', () => {
    state.wsConnected = true;
    setTrayState('unlocked');
    state.mainWindow?.webContents.send('ws-status', 'connected');
    startIdleDetection();
    startForegroundAppMonitoring();
    startUsbDevicesMonitoring();
  });

  state.wsClient.on('disconnected', () => {
    // An earlier connection may close only after the next one is open.
    if (state.wsClient && state.wsClient !== client) return;
    state.wsConnected = false;
    pinEvents.stop();
    stopIdleDetection();
    stopForegroundAppMonitoring();
    stopUsbDevicesMonitoring();
    setTrayState('disconnected');
    state.mainWindow?.webContents.send('ws-status', 'disconnected');
  });

  state.wsClient.on('request_authentication', () => {
    if (firstRun || !state.creds?.id) {
      state.wsClient?.sendRegister();
    } else {
      state.wsClient?.sendAuthenticate({
        id: state.creds.id,
        token: state.creds.token,
        platform: process.platform,
        arch: process.arch,
        appVersion: app.getVersion(),
        updateExtension: osAdapter.updateExtension,
      });
    }
  });

  state.wsClient.on('register_response', async (payload: CompanionRegisterResponseDto) => {
    const url = state.creds?.serverUrl ?? '';
    state.creds = { serverUrl: url, id: payload.id, token: payload.token };
    await saveCredentials(state.creds);
    openPinEvents();
    firstRun = false;
    state.mainWindow?.webContents.send('registered', { id: payload.id });
    // server only sends AUTHENTICATED in reply to AUTHENTICATE; register alone
    // never authenticates, so do it now instead of waiting for a relaunch
    state.wsClient?.sendAuthenticate({
      id: payload.id,
      token: payload.token,
      platform: process.platform,
      arch: process.arch,
      appVersion: app.getVersion(),
      updateExtension: osAdapter.updateExtension,
    });

    // install OS startup entry so the companion launches automatically after login
    osAdapter.installStartupEntry(app).catch((err) => console.warn('[companion] startup entry install failed:', err));
  });

  state.wsClient.on('authenticated', async (payload: CompanionAuthenticatedDto) => {
    state.authenticatedPayload = payload;
    // An older server would not understand them; they wait for a newer one.
    if (payload.pinEvents) pinEvents.start();
    state.serverLocked = payload.locked;
    state.autoLogoffSeconds = autoLogoffFrom(payload.autoLogoffSeconds);
    state.mainWindow?.webContents.send('authenticated', payload);
    openKiosk(payload);
    // restore persisted lock state so a restart doesn't silently unlock
    if (!state.adminOverride) setTrayState(payload.locked ? 'locked' : 'unlocked');
    if (!state.adminOverride) {
      if (payload.locked) showKioskOverlay();
      else hideKioskOverlay();
    }
    if (state.mainWindow && !state.mainWindow.isDestroyed()) {
      setTimeout(() => state.mainWindow?.close(), 1500);
    }
  });

  state.wsClient.on('pin_event_answer', (answer) => pinEvents.answered(answer));

  state.wsClient.on('lock_pc', () => handleLockPc(lockComputer, setTrayState, reloadKiosk));

  state.wsClient.on('unlock_pc', () => handleUnlockPc(unlockComputer, setTrayState));

  state.wsClient.on('device_renamed', (payload) => {
    if (state.authenticatedPayload) {
      state.authenticatedPayload = { ...state.authenticatedPayload, name: payload.deviceName };
    }
  });

  // Only the next load of the kiosk page uses it, so that nobody signed in at the lock screen is thrown out.
  state.wsClient.on('auto_logoff_changed', (payload) => {
    state.autoLogoffSeconds = autoLogoffFrom(payload.autoLogoffSeconds);
  });

  state.wsClient.on('update_available', (payload) => {
    void handleUpdateOffer(state.creds?.serverUrl ?? serverUrl, payload);
  });

  state.wsClient.connect();
}

/**
 * The one rule for connecting a registered PC: at start, after its first PIN and after a permission grant. Never
 * without a PIN, and never a second client.
 */
export function connectIfReady(): boolean {
  if (!state.creds?.id || !state.pinHash || state.wsClient || !allPermissionsGranted()) return false;
  startWsClient(state.creds.serverUrl, false);
  return true;
}

/** Shorter than the setup window's own check, so that the window usually closes before it shows the next step. */
const PERMISSION_POLL_MS = 500;

/** The permission is granted in the system settings, with or without a setup window, so the main process asks. */
function connectOncePermitted(): void {
  if (state.permissionWatch || allPermissionsGranted()) return;
  state.permissionWatch = setInterval(() => {
    if (!allPermissionsGranted()) return;
    clearInterval(state.permissionWatch);
    state.permissionWatch = undefined;
    // Without a PIN nothing connects yet; save-pin does it.
    if (connectIfReady()) state.mainWindow?.close();
  }, PERMISSION_POLL_MS);
}

// ─── Health check ─────────────────────────────────────────────────────────────
// ─── PIN rate limiting ────────────────────────────────────────────────────────
// ponytail: simple exponential backoff; resets on success. Doubles up to 30s.
// ─── Admin override ───────────────────────────────────────────────────────────
// ─── IPC ─────────────────────────────────────────────────────────────────────

ipcMain.handle('get-permissions', () => osAdapter.permissionsStatus());

ipcMain.handle('request-permission', (_evt, name: string) => {
  if (name === 'accessibility') osAdapter.requestPermissions();
  return osAdapter.permissionsStatus();
});

ipcMain.handle('is-pin-set', () => !!state.pinHash);

/**
 * Checked here and not only in the window: once a registered PC has a PIN, its registration and its PIN change only
 * after that PIN was entered.
 */
function pinEntryMissing(): boolean {
  return !!state.creds?.id && !!state.pinHash && !state.pinVerified;
}

ipcMain.handle('save-pin', async (_evt, pin: string) => {
  if (pinEntryMissing()) throw new Error('pin-required');
  const isChange = !!state.pinHash;
  const hash = hashPin(pin);
  await savePin(hash);
  state.pinHash = hash;
  if (isChange) pinEvents.record({ kind: 'pin_changed', succeeded: true });
  // An already-registered device that just set its first PIN can now connect
  // and close the wizard. First-run devices have no creds yet and instead reach
  // the connect step via the URL screen.
  if (connectIfReady()) state.mainWindow?.close();
});

/** Checks and records one try; during a pause it is not checked, and so not recorded. */
function enterPin(pin: string, purpose: 'settings' | 'override' | 'quit'): boolean {
  if (!pin || !pinAllowed()) return false;
  const succeeded = verifyPinHash(pin, state.pinHash);
  if (succeeded) recordPinSuccess();
  else recordPinFailure();
  pinEvents.record({ kind: 'pin_entered', succeeded, purpose, ...(!succeeded && { wrongTries: _pinFailures }) });
  return succeeded;
}

ipcMain.handle('verify-pin', (_evt, pin: string) => {
  const ok = enterPin(pin, state.pinPurpose);
  if (ok) state.pinVerified = true;
  return ok;
});

ipcMain.handle('enable-admin-override', (_evt, pin: string) => {
  if (!enterPin(pin, 'override')) return false;
  enableAdminOverride();
  pinEvents.record({ kind: 'pin_opened', succeeded: true });
  state.mainWindow?.close();
  return true;
});

let isQuitting = false;

ipcMain.handle('confirm-quit', async () => {
  if (isQuitting) return;
  isQuitting = true;
  pinEvents.record({ kind: 'pin_quit', succeeded: true });
  // What is still there then is sent at the next start.
  await pinEvents.flush(QUIT_FLUSH_MS);
  state.allowQuit = true;
  isQuitting = false;
  app.quit();
});

// Actively forget this device's registration. Only way to drop a registration —
// otherwise a device keeps the same id forever. Clears creds, stops the client
// and tears down any session so the wizard returns to a clean first-run state.
// Events that were not sent are lost with it, so the window asks first when there are any.
ipcMain.handle('disconnect', async (_evt, isLossConfirmed: boolean): Promise<DisconnectResult> => {
  if (pinEntryMissing()) return { status: 'pin-required' };
  // One more: that this PC was disconnected gets an entry as well.
  if (!isLossConfirmed && !(pinEvents.canSend && (await pinEvents.flush(DISCONNECT_FLUSH_MS))))
    return { status: 'unsent', count: pinEvents.unsent + 1 };
  pinEvents.record({ kind: 'set_up_again', succeeded: true });
  await pinEvents.flush(isLossConfirmed ? QUIT_FLUSH_MS : DISCONNECT_FLUSH_MS);
  pinEvents.forget();
  state.wsClient?.stop();
  state.wsClient = null;
  state.wsConnected = false;
  state.authenticatedPayload = null;
  state.kioskLocked = false;
  state.adminOverride = false;
  state.serverLocked = false;
  if (state.kioskWindow && !state.kioskWindow.isDestroyed()) state.kioskWindow.destroy();
  await clearCredentials();
  state.creds = null;
  setTrayState('disconnected');
  return { status: 'done' };
});

ipcMain.handle('check-health', async (_evt, serverUrl: string) => {
  return checkHealth(normalizeServerUrl(serverUrl));
});

ipcMain.handle('register', async (_evt, serverUrl: string) => {
  if (pinEntryMissing()) throw new Error('pin-required');
  const { needed, accessibility } = osAdapter.permissionsStatus();
  if (needed && !accessibility) throw new Error('accessibility-permission-required');
  const url = normalizeServerUrl(serverUrl);
  state.creds = { serverUrl: url, id: 0, token: '' };
  startWsClient(url, true);
  return true;
});

ipcMain.handle('get-settings', () => state.settings);

ipcMain.handle('save-settings', (_evt, newSettings: CompanionSettings) => {
  const { foregroundApp } = state.settings;
  state.settings = { ...SETTINGS_DEFAULTS, ...newSettings };
  saveSettings(state.settings);
  // Without a connection nothing is reported, and connecting starts all three with the settings of then.
  if (state.wsConnected) {
    startIdleDetection();
    // They share one adapter, which reads this setting when it starts and then reports the open program: it restarts,
    // with both off before either is back on, only when the setting changed.
    if (state.settings.foregroundApp !== foregroundApp) stopForegroundAppMonitoring();
    stopUsbDevicesMonitoring();
    startForegroundAppMonitoring();
    startUsbDevicesMonitoring();
  }
});

// ─── WebSocket wiring ─────────────────────────────────────────────────────────
// ─── App lifecycle ────────────────────────────────────────────────────────────
app.whenReady().then(async () => {
  setupAppMenu();
  setupTray();
  state.settings = loadSettings();
  state.onAdminOverrideDisable = disableAdminOverride;

  [state.creds, state.pinHash] = await Promise.all([loadCredentials(), loadPin()]);
  openPinEvents();

  // Not tied to the connection: a PC that cannot connect right now must still start after the next login.
  if (state.creds?.id) {
    osAdapter.repairStartupEntry?.(app).catch((err) => console.warn('[companion] startup entry repair failed:', err));
  }

  if (!state.creds?.serverUrl || !state.creds?.id) {
    openWizardWindow();
  } else if (!connectIfReady()) {
    // Existing device missing permissions or a PIN (e.g. registered before PINs
    // existed): run the wizard to fix both before connecting.
    connectOncePermitted();
    openWizardWindow();
  }
});

app.on('window-all-closed', () => {
  // keep running in tray
});

app.on('before-quit', (event) => {
  // A locked machine must never be quittable — not even with a PIN. It unlocks
  // only when the server says so.
  if (state.kioskLocked && !state.allowQuit) {
    event.preventDefault();
    return;
  }
  if (state.pinHash && !state.allowQuit) {
    event.preventDefault();
    openWizardWindow({ requirePin: 'quit' });
    return;
  }
  state.allowQuit = false;
  stopIdleDetection();
  stopForegroundAppMonitoring();
  stopUsbDevicesMonitoring();
  hideKioskOverlay();
  state.wsClient?.stop();
});

export {};
