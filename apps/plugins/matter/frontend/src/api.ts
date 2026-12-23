// Access to the plugin's own backend endpoints (`/api/matter/*`) through the SDK's preconfigured client.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';

export type ConnectionState = 'not_configured' | 'connecting' | 'connected' | 'degraded';
export type DegradedReason = 'unavailable' | 'unauthorized' | 'incompatible' | 'misconfigured';

export interface SupportedCombination {
  wireVersion: number;
  attraccess: string;
  plugin: string;
  sidecar: string;
  matterJs: string;
}

export interface ConnectionStatus {
  state: ConnectionState;
  reason: DegradedReason | null;
  reasonDetail: string | null;
  since: string;
  lastError: {
    code: string;
    message: string;
    correlationId: string | null;
    /** A stable key the page translates, see `ConnectionErrorCause`; older backends send none. */
    cause?: string;
    detail?: string | null;
    details?: { received?: Record<string, unknown>; supported?: SupportedCombination[] };
  } | null;
  nextRetryAt: string | null;
  sidecar: { sidecar: string; matterJs: string; wireVersion: number; build: { version: string } } | null;
  wireVersion: number;
  capabilities: { capabilities: { family: string; available: boolean }[] } | null;
  insecureTransport: boolean;
  supported: SupportedCombination[];
}

export interface ConnectionSettings {
  url: string | null;
  credentialConfigured: boolean;
  credentialUpdatedAt: string | null;
  caCertificate: string | null;
  updatedAt: string | null;
  /** `deployment`: Attraccess's environment provides the connection and it is read-only here. */
  source: 'deployment' | 'settings';
  /** With `deployment`: how the sidecar's certificate is trusted. */
  deploymentTrust: 'derived' | 'ca_file' | 'none' | null;
  /** With `deployment`: what is wrong with the environment (names variables, never values). */
  deploymentProblem: string | null;
}

export interface SettingsInput {
  url: string;
  /** Omitted keeps the stored credential. */
  credential?: string;
  /** A PEM string sets it, `null` clears it, omitted keeps it. */
  caCertificate?: string | null;
}

const api = createPluginApiClient('/api/matter/connection');

export const getSettings = (signal?: AbortSignal) => api.request<ConnectionSettings>('', { signal });
export const getStatus = (signal?: AbortSignal) => api.request<ConnectionStatus>('/status', { signal });
export const saveSettings = (input: SettingsInput) =>
  api.request<ConnectionSettings>('', { method: 'PUT', body: input });
export const removeSettings = () => api.request<null>('', { method: 'DELETE' });
/** "Retry now": reconnects at once with the saved settings and answers with the status right after. */
export const reconnect = () => api.request<ConnectionStatus>('/reconnect', { method: 'POST' });

/** The battery levels that send a notice (percent): 0 < critical < warning ≤ 100. */
export interface BatteryLevels {
  warningPercent: number;
  criticalPercent: number;
}

const batteryApi = createPluginApiClient('/api/matter/battery-settings');

export const getBatteryLevels = () => batteryApi.request<BatteryLevels>('');
export const saveBatteryLevels = (levels: BatteryLevels) =>
  batteryApi.request<BatteryLevels>('', { method: 'PUT', body: levels });
