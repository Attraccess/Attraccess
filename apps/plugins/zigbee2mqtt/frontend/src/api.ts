// The plugin's own endpoints (`/api/zigbee2mqtt/*`) and the few of the host it needs.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';

type BridgeStatus = 'connecting' | 'online' | 'offline' | 'no_answer' | 'server_unreachable';

export interface Bridge {
  id: number;
  name: string | null;
  mqttServerId: number;
  /** Null when the MQTT server is gone. */
  mqttServerName: string | null;
  baseTopic: string;
  status: BridgeStatus;
  version: string | null;
  coordinator: string | null;
  deviceCount: number | null;
  groupCount: number | null;
  deviceIds: string[];
  pairingOpen: boolean;
}

interface BridgeInput {
  name?: string | null;
  mqttServerId: number;
  baseTopic: string;
}

interface FoundBridge {
  mqttServerId: number;
  baseTopic: string;
  version: string;
  deviceCount: number | null;
}

interface Discovery {
  found: FoundBridge[];
  unreachable: number[];
}

export interface PairingDevice {
  deviceId: string;
  name: string;
  status: 'joined' | 'interviewing' | 'ready' | 'failed';
  joinedAt: number;
  manufacturer: string | null;
  model: string | null;
  description: string | null;
  /** What it can do, once it was read. */
  abilities: { en: string; de: string }[];
  suggestedName: string;
}

export interface Pairing {
  open: boolean;
  remainingSeconds: number;
  since: number;
  devices: PairingDevice[];
}

interface DeviceInfo {
  bridgeId: number;
  address: string;
  networkAddress: number | null;
  manufacturer: string | null;
  model: string | null;
  description: string | null;
  powerSource: string | null;
  lastHeard: string | null;
  linkQuality: number | null;
  supportsFirmwareUpdates: boolean;
}

export interface Firmware {
  supported: boolean;
  state: string | null;
  progress: number | null;
  remainingSeconds: number | null;
  installedVersion: string | null;
  latestVersion: string | null;
  error: string | null;
  updated: boolean;
  /** The last update that was started here was stopped, which is no failure. */
  aborted: boolean;
  online: boolean;
}

export interface MqttServer {
  id: number;
  name: string;
}

interface HostDevice {
  provider: string;
  id: string;
  name: string;
  flows: {
    id: number;
    name: string;
    enabled: boolean;
    stopped: boolean;
    resourceId: number | null;
    resourceName: string | null;
  }[];
}

const api = createPluginApiClient('/api/zigbee2mqtt');
const host = createPluginApiClient('/api');

const device = (id: string) => `/devices/${encodeURIComponent(id)}`;
const post = <T = null>(path: string, body?: unknown) =>
  api.request<T>(path, { method: 'POST', ...(body === undefined ? {} : { body }) });

export const listBridges = () => api.request<Bridge[]>('/bridges');
export const createBridge = (input: BridgeInput) => post<Bridge>('/bridges', input);
export const updateBridge = (id: number, input: BridgeInput) =>
  api.request<Bridge>(`/bridges/${id}`, { method: 'PUT', body: input });
export const deleteBridge = (id: number) => api.request<null>(`/bridges/${id}`, { method: 'DELETE' });
export const discover = (serverIds: number[]) => post<Discovery>('/discovery', { serverIds });

/** Without `since`: who joined in the window that is open. */
export const getPairing = (bridgeId: number, since?: number) =>
  api.request<Pairing>(`/bridges/${bridgeId}/pairing`, { query: { since } });
export const startPairing = (bridgeId: number) => post<{ since: number }>(`/bridges/${bridgeId}/pairing/start`);
export const stopPairing = (bridgeId: number) => post(`/bridges/${bridgeId}/pairing/stop`);

export const getDevice = (id: string) => api.request<DeviceInfo>(device(id));
export const setUpDevice = (id: string) => post(`${device(id)}/setup`);
export const forceRemoveDevice = (id: string) => post(`${device(id)}/force-remove`);
export const getFirmware = (id: string) => api.request<Firmware>(`${device(id)}/firmware`);
export const checkFirmware = (id: string) => post<{ available: boolean }>(`${device(id)}/firmware/check`);
export const installFirmware = (id: string) => post(`${device(id)}/firmware/install`);
export const abortFirmware = (id: string) => post(`${device(id)}/firmware/abort`);

export const getSettings = () => api.request<{ pictures: boolean }>('/settings');
export const saveSettings = (pictures: boolean) =>
  api.request<{ pictures: boolean }>('/settings', { method: 'PUT', body: { pictures } });

export const listMqttServers = () => host.request<MqttServer[]>('/mqtt/servers');
export const listHostDevices = async () => (await host.request<{ devices: HostDevice[] }>('/devices')).devices;
/** MQTT devices that use the topics of a device of a plugin. */
export const listMqttReplacements = () =>
  host.request<{ keptBoth: boolean; target: { provider: string } }[]>('/devices/mqtt-replacements');
export const renameDevice = (id: string, name: string) =>
  host.request<null>(`/devices/zigbee2mqtt/${encodeURIComponent(id)}`, { method: 'PATCH', body: { name } });
