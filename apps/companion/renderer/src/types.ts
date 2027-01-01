export type Step = 'loading' | 'permissions' | 'pin-setup' | 'pin-entry' | 'url' | 'register' | 'done' | 'settings';

export interface Permissions {
  needed: boolean;
  accessibility: boolean;
}

export interface CompanionSettings {
  idleTimeoutMinutes: number;
  foregroundApp: boolean;
  usbDevices: boolean;
}

export type DisconnectResult = { status: 'done' | 'pin-required' } | { status: 'unsent'; count: number };

export interface CompanionBridge {
  checkHealth: (url: string) => Promise<boolean>;
  register: (url: string) => Promise<void>;
  getPermissions: () => Promise<Permissions>;
  requestPermission: (name: 'accessibility') => Promise<Permissions>;
  isPinSet: () => Promise<boolean>;
  savePin: (pin: string) => Promise<void>;
  verifyPin: (pin: string) => Promise<boolean>;
  confirmQuit: () => Promise<void>;
  /** `unsent`: entries for the audit log would be lost; call it again with true when the person agrees. */
  disconnect: (isLossConfirmed: boolean) => Promise<DisconnectResult>;
  getSettings: () => Promise<CompanionSettings>;
  saveSettings: (s: CompanionSettings) => Promise<void>;
  enableAdminOverride: (pin: string) => Promise<boolean>;
  onInit: (
    cb: (data: {
      serverUrl?: string;
      requirePin?: 'settings' | 'quit' | 'admin-override';
      registered: boolean;
      connected: boolean;
    }) => void,
  ) => void;
  onWsStatus: (cb: (status: 'connected' | 'disconnected') => void) => void;
  onRegistered: (cb: (data: { id: number }) => void) => void;
  onAuthenticated: (cb: (data: unknown) => void) => void;
}

declare global {
  interface Window {
    companion: CompanionBridge;
  }
}
