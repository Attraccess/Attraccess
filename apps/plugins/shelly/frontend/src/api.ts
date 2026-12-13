// Access to the plugin's own backend endpoints (`/api/shelly/*`) through the
// SDK's preconfigured client — it supplies the host's API origin, the session
// cookie and JSON/error handling.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';

export type AuthState = 'unknown' | 'none' | 'required';

/**
 * The admin password Attraccess stores for the device (encrypted on the server; never sent back):
 * `missing` — none stored, `stored` — stored and accepted, `rejected` — the device refused it or it can no longer be
 * decrypted, so it has to be stored again.
 */
export type AdminPasswordState = 'missing' | 'stored' | 'rejected';

export interface ShellyDevice {
  id: number;
  /** The MAC address, which names the device in flows; null until it answered for the first time. */
  hardwareId: string | null;
  name: string;
  ipAddress: string;
  generation: number | null;
  model: string | null;
  authState: AuthState;
  adminPasswordState: AdminPasswordState;
  lastProbeAt: string | null;
  lastProbeError: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ShellyDeviceInfo {
  generation: number;
  status: unknown;
  config: unknown;
  fetchedAt: string;
}

const api = createPluginApiClient('/api/shelly');

export function listDevices(): Promise<ShellyDevice[]> {
  return api.request<ShellyDevice[]>('/devices');
}

/** A protected device with no usable stored admin password: only storing it (or deleting the device) is possible. */
export function needsAdminPassword(device: Pick<ShellyDevice, 'authState' | 'adminPasswordState'>): boolean {
  return device.authState === 'required' && device.adminPasswordState !== 'stored';
}

/** `adminPassword` is verified against a protected device before it is stored; a wrong one rejects the add. */
export function addDevice(input: { ipAddress: string; name?: string; adminPassword?: string }): Promise<ShellyDevice> {
  return api.request<ShellyDevice>('/devices', { method: 'POST', body: input });
}

/** Verifies the device's admin password against the device and stores it encrypted on the server. */
export function storeAdminPassword(id: number, password: string): Promise<ShellyDevice> {
  return api.request<ShellyDevice>(`/devices/${id}/credentials`, { method: 'POST', body: { password } });
}

export function reprobeDevice(id: number): Promise<ShellyDevice> {
  return api.request<ShellyDevice>(`/devices/${id}/probe`, { method: 'POST' });
}

/** `revokeFailed` names a broker user Attraccess created for the device that could not be removed (remove by hand). */
export function deleteDevice(id: number): Promise<{ deleted: boolean; revokeFailed?: MqttProvisioning | null }> {
  return api.request<{ deleted: boolean; revokeFailed?: MqttProvisioning | null }>(`/devices/${id}`, {
    method: 'DELETE',
  });
}

// The server authenticates with the stored admin password.
export function getDeviceInfo(id: number): Promise<ShellyDeviceInfo> {
  return api.request<ShellyDeviceInfo>(`/devices/${id}/info`, { method: 'POST' });
}

export type FirmwareStage = 'stable' | 'beta';
export type FirmwareState = 'idle' | 'pending' | 'updating' | 'unknown';

export interface FirmwareStatus {
  generation: number;
  currentVersion: string | null;
  available: Record<FirmwareStage, string | null>;
  hasUpdate: boolean;
  state: FirmwareState;
  fetchedAt: string;
}

export interface FirmwareOverviewEntry {
  deviceId: number;
  status: FirmwareStatus | null;
  error: string | null;
}

/** Firmware state of every registered device, checked in one round trip. */
export function listFirmware(): Promise<FirmwareOverviewEntry[]> {
  return api.request<FirmwareOverviewEntry[]>('/devices/firmware');
}

export function getFirmware(id: number): Promise<FirmwareStatus> {
  return api.request<FirmwareStatus>(`/devices/${id}/firmware`);
}

export function startFirmwareUpdate(
  id: number,
  input: { stage: FirmwareStage },
): Promise<{ started: true; stage: FirmwareStage }> {
  return api.request<{ started: true; stage: FirmwareStage }>(`/devices/${id}/firmware/update`, {
    method: 'POST',
    body: input,
  });
}

/** Sets a new admin password on the device (authenticating with the stored one) and stores it. */
export function setAdminPassword(id: number, input: { password: string }): Promise<ShellyDevice> {
  return api.request<ShellyDevice>(`/devices/${id}/auth`, { method: 'POST', body: input });
}

export interface DiscoveredDevice {
  deviceId: number;
  ipAddress: string;
  name: string;
  generation: number;
  model: string | null;
  authState: AuthState;
  /** True when this run added the device; false when it was already registered. */
  isNew: boolean;
  source: 'mdns' | 'scan';
}

export interface DiscoveryResult {
  subnets: string[];
  probed: number;
  devices: DiscoveredDevice[];
}

/**
 * Runs discovery on the server (mDNS + subnet scan) and returns what it found.
 * Slow by nature — a /24 scan takes a few seconds — so callers must show a
 * pending state.
 */
export function discoverDevices(input: { cidr?: string } = {}): Promise<DiscoveryResult> {
  return api.request<DiscoveryResult>('/discovery', { method: 'POST', body: input });
}

/** TLS towards the broker: off, on with the device's built-in CA bundle, or on without certificate checks. */
export type MqttTls = 'off' | 'verify' | 'insecure';

/** A broker user Attraccess created for a device. Its password is never stored or returned. */
export interface MqttProvisioning {
  mqttServerId: number;
  username: string;
}

/** The device's MQTT settings as it reports them. Never carries a password. */
export interface ShellyMqttState {
  generation: number;
  /** A Gen4 device in Zigbee mode is reached through Zigbee2MQTT; its MQTT settings cannot be changed here. */
  zigbeeMode: boolean;
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  username: string | null;
  clientId: string | null;
  /** Gen2+ only; Gen1 topics are fixed as `shellies/<clientId>/…`. */
  topicPrefix: string | null;
  connected: boolean;
  provisioned: MqttProvisioning | null;
  /** The broker username automatic credentials use for this device (`shelly-<device id>`). */
  provisioningUsername: string | null;
}

export interface ShellyMqttConfigureResult extends ShellyMqttState {
  /** A broker user the device stopped using that could not be removed; the admin removes it by hand. */
  revokeFailed: MqttProvisioning | null;
  /** The settings were written but the device did not confirm the restart that applies them. */
  restartUnconfirmed: boolean;
}

export type MqttCredentialsInput =
  { mode: 'manual'; username: string; password?: string } | { mode: 'provision'; mqttServerId: number };

export interface ShellyMqttConfigInput {
  enabled: boolean;
  host: string;
  port: number;
  tls: MqttTls;
  clientId?: string;
  topicPrefix?: string;
  credentials: MqttCredentialsInput;
}

export function getMqttState(id: number): Promise<ShellyMqttState> {
  return api.request<ShellyMqttState>(`/devices/${id}/mqtt`);
}

/** Pushes the settings to the device, which restarts to apply them. */
export function configureMqtt(id: number, input: ShellyMqttConfigInput): Promise<ShellyMqttConfigureResult> {
  return api.request<ShellyMqttConfigureResult>(`/devices/${id}/mqtt`, { method: 'PUT', body: input });
}

/** Whether Attraccess can create broker users on this MQTT server (exactly one provisioning provider). */
export function getMqttProvisioning(serverId: number): Promise<{ available: boolean; providerName: string | null }> {
  return api.request<{ available: boolean; providerName: string | null }>(`/mqtt/servers/${serverId}/provisioning`);
}

/** An MQTT server configured in Attraccess (host API; the response never carries its password). */
export interface AttraccessMqttServer {
  id: number;
  name: string;
  host: string;
  port: number;
  useTls: boolean;
  tlsInsecure: boolean;
}

const hostApi = createPluginApiClient('/api');

export interface FlowUsingDevice {
  id: number;
  name: string;
  /** The resource the flow belongs to; null for a global flow. */
  resourceName: string | null;
}

/** The flows that use a device, over all resources (host API). */
export async function getFlowsUsingDevice(hardwareId: string): Promise<FlowUsingDevice[]> {
  const { flows } = await hostApi.request<{ flows: FlowUsingDevice[] }>(
    `/devices/shelly/${encodeURIComponent(hardwareId)}/flows`,
  );
  return flows;
}

export function listMqttServers(): Promise<AttraccessMqttServer[]> {
  return hostApi.request<AttraccessMqttServer[]>('/mqtt/servers');
}
