// What switching a Shelly between Wi-Fi and Zigbee asks for: this plugin about the Shelly, the Zigbee2MQTT plugin about
// pairing, and the host about devices and flows. The two plugins never import each other.
import { createPluginApiClient } from '@attraccess/plugins-frontend-sdk';

/** The host's answer to replacing a device, as far as it is shown. */
export interface ReplacementReport {
  flows: {
    flowId: number;
    name: string;
    enabled: boolean;
    stopped: boolean;
    scope: 'resource' | 'global';
    resourceId: number | null;
    resourceName: string | null;
    status: 'convertible' | 'converted' | 'conflict';
    conflicts: { nodeId: string | null; nodeType: string | null; code: string; text: { en: string; de: string } }[];
  }[];
  hidden: { converted: number; conflicts: number };
  /** Flows, hidden ones too, that cannot change now: in use, being edited or changed meanwhile. */
  waiting: number;
}

export interface ZigbeeState {
  name: string;
  ipAddress: string;
  reachable: boolean;
  /** Why it does not answer. */
  problem: 'unreachable' | 'password' | 'other_device' | 'refused' | null;
  radio: boolean | null;
  enabled: boolean;
  networkState: string | null;
  address: string;
  link: { deviceId: string; parts: Record<string, string> } | null;
}

export interface Bridge {
  id: number;
  name: string | null;
  baseTopic: string;
  mqttServerName: string | null;
  status: string;
}

export interface JoinedDevice {
  deviceId: string;
  status: 'joined' | 'interviewing' | 'ready' | 'failed';
  name: string;
  manufacturer: string | null;
  model: string | null;
}

export interface HostPart {
  key: string;
  states: { key: string; reading?: { value: unknown } }[];
  actions: { key: string }[];
}

export interface HostDevice {
  provider: string;
  id: string;
  name: string;
  /** Why the host cannot describe it, such as a missing plugin; null or absent while it can. */
  missing?: string | null;
  attention?: { key: string }[];
  flows: {
    id: number;
    name: string;
    enabled: boolean;
    stopped: boolean;
    resourceId: number | null;
    resourceName: string | null;
  }[];
}

const shelly = createPluginApiClient('/api/shelly/zigbee');
const bridges = createPluginApiClient('/api/zigbee2mqtt/bridges');
const zigbeeDevices = createPluginApiClient('/api/zigbee2mqtt/devices');
const host = createPluginApiClient('/api/devices');

const device = (provider: string, id: string) => `/${provider}/${encodeURIComponent(id)}`;

export const zigbeeApi = {
  state: (hardwareId: string) => shelly.request<ZigbeeState>(`/${hardwareId}`),
  enable: (hardwareId: string) => shelly.request(`/${hardwareId}/enable`, { method: 'POST' }),
  disable: (hardwareId: string) => shelly.request(`/${hardwareId}/disable`, { method: 'POST' }),
  steer: (hardwareId: string) => shelly.request(`/${hardwareId}/steer`, { method: 'POST' }),
  link: (hardwareId: string, body: { deviceId: string; parts: Record<string, string> }) =>
    shelly.request(`/${hardwareId}/link`, { method: 'PUT', body }),
  unlink: (hardwareId: string) => shelly.request(`/${hardwareId}/link`, { method: 'DELETE' }),

  /** Fails with 404 without the Zigbee2MQTT plugin. */
  bridges: () => bridges.request<Bridge[]>(''),
  startPairing: (bridgeId: number) =>
    bridges.request<{ since: number }>(`/${bridgeId}/pairing/start`, { method: 'POST' }),
  pairing: (bridgeId: number, since: number) =>
    bridges.request<{ open: boolean; remainingSeconds: number; devices: JoinedDevice[] }>(`/${bridgeId}/pairing`, {
      query: { since: String(since) },
    }),
  stopPairing: (bridgeId: number) => bridges.request(`/${bridgeId}/pairing/stop`, { method: 'POST' }),

  /** Where Zigbee2MQTT lists a device; fails with 404 while it does not. */
  zigbeeDevice: (deviceId: string) => zigbeeDevices.request<{ bridgeId: number }>(`/${encodeURIComponent(deviceId)}`),
  /** Zigbee2MQTT forgets the device without telling it. */
  forceRemove: (deviceId: string) =>
    zigbeeDevices.request(`/${encodeURIComponent(deviceId)}/force-remove`, { method: 'POST' }),

  device: (provider: string, id: string) =>
    host.request<HostDevice & { parts: HostPart[] }>(`${device(provider, id)}/details`),
  rename: (provider: string, id: string, name: string) =>
    host.request(device(provider, id), { method: 'PATCH', body: { name } }),
  remove: (provider: string, id: string) => host.request(device(provider, id), { method: 'DELETE' }),
  replace: (provider: string, id: string, to?: { provider: string; deviceId: string }) =>
    host.request<ReplacementReport>(`${device(provider, id)}/replacement`, {
      method: 'POST',
      body: to ? { to } : {},
    }),
  previewReplacement: (provider: string, id: string, to: { provider: string; deviceId: string }) =>
    host.request<ReplacementReport>(`${device(provider, id)}/replacement/preview`, { method: 'POST', body: { to } }),
};

export type ZigbeeApi = typeof zigbeeApi;
