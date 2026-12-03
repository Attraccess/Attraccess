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

export function deleteDevice(id: number): Promise<{ deleted: boolean }> {
  return api.request<{ deleted: boolean }>(`/devices/${id}`, { method: 'DELETE' });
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
