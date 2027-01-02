import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import type {
  ConnectionChange,
  ControllerManagement,
  ControllerRemoval,
  RootPassword,
} from '../../../shared/management';
import type { SetupCheck, SetupCredentials, SetupDiscovery, SetupStart, SetupView } from '../../../shared/setup';
import type { ConfigurationValidationError, WagoConfigurationSnapshot } from '../../../backend/configuration/model';
import type { ConfigurationEditorMetadata } from '../../../backend/configuration/editor';

export interface WagoConfigurationDraft {
  controllerId: number;
  snapshot: string;
  presetProvenance: string | null;
  updatedAt: string;
}

export interface WagoController {
  id: number;
  hardwareId: string;
  trustState: 'untrusted' | 'claimed';
  name: string | null;
  mqttServerId: number | null;
  protocolVersion: string;
  runtimeVersion: string;
  capabilities: string;
  lastSequence: number;
  lastHeartbeatAt: string | null;
  lastSeenAt: string;
  compatibilityError: string | null;
  /** CC100 order number detected at commissioning; null when unknown (shown as the legacy 751-9301). */
  controllerModel?: string | null;
  connectivity: 'online' | 'stale' | 'untrusted';
}

export interface WagoSettings {
  defaultMqttServerId: number | null;
}

export interface ConfigurationImpact {
  channelId: string;
  /** `changed`: a command node of a flow can no longer run on this channel. */
  change: 'removed' | 'disabled' | 'changed';
  flows: Array<{
    resourceId: number | null;
    flowId: number | null;
    /** Name of the flow; null when it could not be loaded. */
    flowName: string | null;
  }>;
}

export interface ConfigurationRevision {
  presetProvenance?: string | null;
  revision: number;
  contentHash: string;
  state: 'pending' | 'published' | 'applied' | 'rejected';
  rejectionErrors: string | null;
  publishedAt: string;
  reportedAt: string | null;
}

/** One entry of the version history. */
export interface ConfigurationRevisionEntry extends ConfigurationRevision {
  /** The configuration the controller runs. */
  active: boolean;
  /** Only for a rejected version. */
  snapshot?: string;
}

export interface ConfigurationRevisionPage {
  revisions: ConfigurationRevisionEntry[];
  offset: number;
  limit: number;
}

export type DraftIdentity = Pick<WagoConfigurationDraft, 'snapshot' | 'presetProvenance' | 'updatedAt'>;

export interface MqttServer {
  id: number;
  name: string;
  host: string;
  port: number;
  useTls: boolean;
}

export const api = createPluginApiClient('/api/wago');

export const getControllerManagement = (id: number) =>
  api.request<ControllerManagement>(`/controllers/${id}/management`);

export const retryControllerSoftware = (id: number) =>
  api.request<void>(`/controllers/${id}/software/retry`, { method: 'POST' });

export const changeControllerConnection = (id: number, change: ConnectionChange) =>
  api.request<void>(`/controllers/${id}/connection`, { method: 'POST', body: change });

/** Audited by the server. */
export const getRootPassword = (id: number) =>
  api.request<RootPassword>(`/controllers/${id}/root-password`, { method: 'POST' });

export const getConfigurationBaseline = (id: number) =>
  api.request<(ConfigurationRevision & { snapshot: string }) | null>(`/controllers/${id}/configuration/baseline`);

export const getDraft = (id: number) =>
  api.request<WagoConfigurationDraft | null>(`/controllers/${id}/configuration/draft`);

export const getSettings = () => api.request<WagoSettings>('/settings');

export const hostApi = createPluginApiClient('/api');

export const listConfigurationRevisions = (id: number, offset: number) =>
  api.request<ConfigurationRevisionPage>(`/controllers/${id}/configuration/revisions?offset=${offset}&limit=20`);

export const listControllers = () => api.request<WagoController[]>('/controllers');

export const listMqttServers = () => hostApi.request<MqttServer[]>('/mqtt/servers');

export type ApplyResult =
  | { status: 'applied'; revision: ConfigurationRevision }
  | { status: 'invalid'; errors: ConfigurationValidationError[] }
  | { status: 'confirm'; impacts: ConfigurationImpact[] };

/** Publishes the saved draft. `force`: although flows would break. */
export const applyConfiguration = (id: number, force: boolean, expectedDraft?: DraftIdentity) =>
  api.request<ApplyResult>(`/controllers/${id}/configuration/apply`, {
    method: 'POST',
    body: { force, expectedDraft },
  });

/** Loads an earlier version into the saved draft; nothing reaches the controller. */
export const restoreConfigurationRevision = (id: number, revision: number) =>
  api.request<WagoConfigurationDraft>(`/controllers/${id}/configuration/revisions/${revision}/restore`, {
    method: 'POST',
  });

/** `force` deletes the registration without cleaning up the CC100. */
export const removeController = (id: number, force = false) =>
  api.request<ControllerRemoval>(`/controllers/${id}${force ? '?force=true' : ''}`, { method: 'DELETE' });

export const manualCommand = (id: number, command: ManualCommand) =>
  api.request<{ result: 'acknowledged' | 'rejected' | 'timeout' | 'transport_failure' }>(
    `/controllers/${id}/commands`,
    { method: 'POST', body: command },
  );

export interface ManualCommand {
  channelId: string;
  action: 'set' | 'pulse' | 'release';
  value?: boolean;
  expectedConfigurationRevision: number;
  acknowledgementTimeoutSeconds: number;
}

export const saveDraft = (
  id: number,
  snapshot: unknown,
  metadata?: ConfigurationEditorMetadata,
  expectedDraft?: DraftIdentity | null,
) =>
  api.request<WagoConfigurationDraft>(`/controllers/${id}/configuration/draft`, {
    method: 'POST',
    body: { snapshot, metadata, expectedDraft },
  });

/** `controllerId`: set an already registered controller up again. */
type SetupLogin = SetupCredentials & { mqttServerId?: number; controllerId?: number };

export const discoverControllers = (appHost: string, range: string, signal?: AbortSignal) =>
  api.request<SetupDiscovery>(
    `/setup/discovery?appHost=${encodeURIComponent(appHost)}${range ? `&range=${encodeURIComponent(range)}` : ''}`,
    { signal },
  );

export const listSetups = () => api.request<SetupView[]>('/setup');

export const getSetup = (id: number) => api.request<SetupView>(`/setup/${id}`);

export const blinkController = (login: SetupLogin) =>
  api.request<{ blinked: boolean }>('/setup/blink', { method: 'POST', body: login });

export const checkController = (login: SetupLogin) =>
  api.request<SetupCheck>('/setup/check', { method: 'POST', body: login });

export const startSetup = (input: SetupLogin & { name: string }) =>
  api.request<SetupStart>('/setup', { method: 'POST', body: input });

export const retrySetup = (id: number) => api.request<SetupStart>(`/setup/${id}/retry`, { method: 'POST' });

export const stopSetup = (id: number) => api.request<SetupView>(`/setup/${id}/stop`, { method: 'POST' });

export const setSettings = (defaultMqttServerId: number | null) =>
  api.request<WagoSettings>('/settings', { method: 'POST', body: { defaultMqttServerId } });

export type { ConfigurationEditorMetadata, ConfigurationValidationError, WagoConfigurationSnapshot };

export type { ConnectionChange, ControllerManagement, ControllerRemoval };
