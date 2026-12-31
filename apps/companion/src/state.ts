import type { BrowserWindow, Tray } from 'electron';
import type { CompanionWsClient, CompanionAuthenticatedDto } from '@attraccess/companion-ws-client';
import { DEFAULT_AUTO_LOGOFF_SECONDS } from './auto-logoff';
import type { StoredCredentials } from './keychain';
import type { CompanionSettings } from './settings';
import { SETTINGS_DEFAULTS } from './settings';

export const state = {
  tray: null as Tray | null,
  mainWindow: null as BrowserWindow | null,
  kioskWindow: null as BrowserWindow | null,
  wsClient: null as CompanionWsClient | null,
  creds: null as StoredCredentials | null,
  autoLogoffSeconds: DEFAULT_AUTO_LOGOFF_SECONDS,
  authenticatedPayload: null as CompanionAuthenticatedDto | null,
  pinHash: null as string | null,
  /** The PIN was entered in the setup window that is open now. */
  pinVerified: false,
  /** What the PIN is asked for in that window. */
  pinPurpose: 'settings' as 'settings' | 'quit',
  permissionWatch: undefined as ReturnType<typeof setInterval> | undefined,
  allowQuit: false,
  updateInProgress: false,
  updateRefused: false,
  kioskLocked: false,
  wsConnected: false,
  adminOverride: false,
  serverLocked: false,
  currentTrayState: 'disconnected' as 'locked' | 'unlocked' | 'disconnected',
  onAdminOverrideDisable: null as (() => void) | null,
  settings: { ...SETTINGS_DEFAULTS } as CompanionSettings,
};
