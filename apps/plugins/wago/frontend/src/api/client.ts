import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';
import type { SetupCheck, SetupCredentials, SetupDiscovery, SetupStart, SetupView } from '../../../shared/setup';
import type { ConfigurationValidationError, WagoConfigurationSnapshot } from '../../../backend/configuration/model';
import type { ConfigurationEditorMetadata } from '../../../backend/configuration/editor';

export interface WagoConfigurationDraft {
  controllerId: number;
  snapshot: string;
  reviewedHash: string | null;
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
  connectivity: 'online' | 'stale' | 'untrusted' | 'runtime_check' | 'runtime_update';
}

export interface WagoSettings {
  defaultMqttServerId: number | null;
}

export interface ConfigurationDiff {
  path: string;
  previous: unknown;
  current: unknown;
}

export interface ConfigurationImpact {
  channelId: string;
  message: string;
  /** `channel_disabled`: the revision disables a channel that flows may read. */
  code?: 'channel_disabled';
  references: Array<{
    resourceId: number | null;
    flowId: number | null;
    /** Name of the flow; null when it could not be loaded. */
    flowName?: string | null;
    nodeId: string;
    nodeType: string;
  }>;
}

export interface ConfigurationRevision {
  presetProvenance?: string | null;
  revision: number;
  contentHash: string;
  state: 'pending' | 'published' | 'applied' | 'rejected';
  rejectionErrors: string | null;
  rejectionAcknowledgedAt?: string | null;
  rejectionAcknowledgedBy?: number | null;
  publishedAt: string;
  reportedAt: string | null;
}

export interface ConfigurationValidationResult {
  valid: boolean;
  errors: ConfigurationValidationError[];
}

export interface ConfigurationRevisionPage {
  revisions: ConfigurationRevision[];
  offset: number;
  limit: number;
}

export interface ConfigurationReview {
  draft: WagoConfigurationDraft;
  previous: (ConfigurationRevision & { snapshot: string }) | null;
  changed: boolean;
  diff: ConfigurationDiff[];
  impacts: ConfigurationImpact[];
  metadataDiff?: ConfigurationDiff[];
}

export type DraftIdentity = Pick<WagoConfigurationDraft, 'snapshot' | 'presetProvenance' | 'updatedAt'>;

export interface MqttServer {
  id: number;
  name: string;
  host: string;
  port: number;
  useTls: boolean;
}

export interface NetworkChangeStatus {
  available: boolean;
  targetHost: string | null;
  mqttServerId: number | null;
  pendingCredentialRetirements: number;
  operation: {
    targetHost: string;
    mqttServerId: number | null;
    phase: 'connecting' | 'provisioning' | 'applying' | 'verifying' | 'saving' | 'completed';
    failure: string | null;
    running: boolean;
  } | null;
}

export interface RevisionPreview {
  draftHash: string;
  revision: ConfigurationRevision & { snapshot: string };
  current: (ConfigurationRevision & { snapshot: string }) | null;
  diff: ConfigurationDiff[];
  impacts: ConfigurationImpact[];
  metadataDiff?: ConfigurationDiff[];
  /** Why the server would refuse to publish this revision again, including the configuration limits. */
  errors?: ConfigurationValidationError[];
}

export interface RuntimeUpdateStatus {
  runtime?: {
    runningVersion: string;
    runningImageId: string | null;
    desiredVersion: string | null;
    desiredImageId: string | null;
  };
  blocker?: string;
  runtimeUpdateRequired?: boolean;
  sessionId: number | null;
  /** Where Attraccess reaches the controller, and the firmware its setup read. */
  address: string | null;
  firmware: string | null;
  management: 'pending' | 'verified' | 'managed' | 'recovery_required' | 'retiring' | 'retired' | 'reenrol_required';
  keyFingerprint: string | null;
  physicalQualification: 'unverified';
  update: {
    phase:
      | 'blocked'
      | 'preparing'
      | 'staging'
      | 'activating'
      | 'verifying'
      | 'accepting'
      | 'recovering'
      | 'recovery_required'
      | 'failed'
      | 'current';
    desiredImageId: string;
    /** The installed image once the record is current; differs from the desired one after a same-version rebuild. */
    currentImageId?: string;
    /** The attempt only checks the installed runtime; nothing is transferred or restarted. */
    verificationOnly?: boolean;
    desiredRuntimeVersion?: string;
    previousRuntimeVersion?: string | null;
    previousImageId: string | null;
    buildId: string;
    attempt: number;
    failure: string | null;
    storageDiagnostics?: { path: string; requiredKiB: number; availableKiB: number }[];
    retryAt: number;
    cleanupAttempt?: number;
    cleanupRetryAt?: number;
  } | null;
}

export const api = createPluginApiClient('/api/wago');

export const acknowledgeConfigurationRejection = (
  id: number,
  revision: number,
  contentHash: string,
  reportedAt: string,
) =>
  api.request<ConfigurationRevision>(`/controllers/${id}/configuration/revisions/${revision}/acknowledge-rejection`, {
    method: 'POST',
    body: { contentHash, reportedAt },
  });

export const changeControllerNetwork = (id: number, input: { targetHost: string; mqttServerId: number | null }) =>
  api.request<NetworkChangeStatus>(`/controllers/${id}/network-change`, { method: 'POST', body: input });

export const getConfigurationBaseline = (id: number) =>
  api.request<(ConfigurationRevision & { snapshot: string }) | null>(`/controllers/${id}/configuration/baseline`);

export const getDraft = (id: number) =>
  api.request<WagoConfigurationDraft | null>(`/controllers/${id}/configuration/draft`);

export const getNetworkChangeStatus = (id: number) =>
  api.request<NetworkChangeStatus>(`/controllers/${id}/network-change`);

export const getRootRecoveryPassword = (sessionId: number) =>
  api.request<{ password: string }>(`/setup/${sessionId}/root-recovery`, {
    method: 'POST',
    body: { confirm: true },
  });

export const getRuntimeUpdateStatus = (id: number) =>
  api.request<RuntimeUpdateStatus>(`/controllers/${id}/runtime-update`);

export const getSettings = () => api.request<WagoSettings>('/settings');

export const hostApi = createPluginApiClient('/api');

export const listConfigurationRevisions = (id: number, offset: number) =>
  api.request<ConfigurationRevisionPage>(`/controllers/${id}/configuration/revisions?offset=${offset}&limit=20`);

export const listControllers = () => api.request<WagoController[]>('/controllers');

export const listMqttServers = () => hostApi.request<MqttServer[]>('/mqtt/servers');

export const previewConfigurationRevision = (id: number, revision: number) =>
  api.request<RevisionPreview>(`/controllers/${id}/configuration/revisions/${revision}/preview`);

export const publishConfiguration = (id: number, force: boolean, reviewedHash: string) =>
  api.request<ConfigurationRevision>(`/controllers/${id}/configuration/publish`, {
    method: 'POST',
    body: { force, reviewedHash },
  });

/** `force` deletes the registration without cleaning up the CC100. */
export const removeController = (id: number, force = false) =>
  api.request<void>(`/controllers/${id}${force ? '?force=true' : ''}`, { method: 'DELETE' });

export interface ControllerRemovalInfo {
  manualRevocationRequired: boolean;
  credentials: Array<{ mqttServerId: number; username: string; vhost: string }>;
}

/** The broker credentials removal needs revoked by hand. */
export const getControllerRemoval = (id: number) => api.request<ControllerRemovalInfo>(`/controllers/${id}/removal`);

/**
 * Removes the controller after the operator confirmed revoking its MQTT credentials on the broker by hand. The
 * confirmation covers exactly the credentials the dialog listed; the server refuses if it now needs others.
 */
export const confirmManualRevocation = (
  id: number,
  force: boolean,
  credentials: ReadonlyArray<{ mqttServerId: number; username: string }>,
) =>
  api.request<void>(`/controllers/${id}/removal/manual-revocation`, {
    method: 'POST',
    body: {
      credentialsRevoked: true,
      credentials: credentials.map(({ mqttServerId, username }) => ({ mqttServerId, username })),
      force,
    },
  });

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

export const retirePreviousMqttCredentials = (id: number) =>
  api.request<NetworkChangeStatus>(`/controllers/${id}/network-change/retire-credentials`, { method: 'POST' });

export const retryControllerNetworkChange = (id: number) =>
  api.request<NetworkChangeStatus>(`/controllers/${id}/network-change/retry`, { method: 'POST' });

export const retryManagedAccess = (sessionId: number) =>
  api.request<void>(`/setup/${sessionId}/access-retry`, { method: 'POST' });

export const retryRuntimeUpdate = (controllerId: number) =>
  api.request<void>(`/controllers/${controllerId}/runtime-update/retry`, { method: 'POST' });

export const reviewConfiguration = (id: number) =>
  api.request<ConfigurationReview>(`/controllers/${id}/configuration/review`, { method: 'POST' });

export const rollbackConfiguration = (
  id: number,
  revision: number,
  force: boolean,
  sourceHash: string,
  currentHash: string | null,
  draftHash: string,
) =>
  api.request<ConfigurationRevision>(`/controllers/${id}/configuration/rollback/${revision}`, {
    method: 'POST',
    body: { force, sourceHash, currentHash, draftHash },
  });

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

type SetupLogin = SetupCredentials & { mqttServerId?: number };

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

export const validateConfiguration = (id: number, snapshot: WagoConfigurationSnapshot) =>
  api.request<ConfigurationValidationResult>(`/controllers/${id}/configuration/validate`, {
    method: 'POST',
    body: { snapshot },
  });

export type { ConfigurationEditorMetadata, ConfigurationValidationError, WagoConfigurationSnapshot };
