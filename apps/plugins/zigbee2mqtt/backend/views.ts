// What the plugin's own pages are told about connections and devices.
import type { BridgeConnection } from './bridge/connection';
import { groupDeviceId } from './bridge/inventory';
import type { BridgeStatus } from './bridge/model';
import type { Z2mDevice } from './z2m/messages';

export interface BridgeView {
  id: number;
  name: string | null;
  mqttServerId: number;
  /** What the MQTT server is called in the settings; null when that is not known. */
  mqttServerName: string | null;
  baseTopic: string;
  status: BridgeStatus;
  version: string | null;
  coordinator: string | null;
  deviceCount: number | null;
  groupCount: number | null;
  /** Its devices and groups as Attraccess names them. */
  deviceIds: string[];
  pairingOpen: boolean;
}

export function bridgeView(connection: BridgeConnection, mqttServerName: string | null): BridgeView {
  const { config, inventory, status } = connection;
  const info = inventory?.info;
  return {
    ...config,
    mqttServerName,
    status,
    version: info?.version ?? null,
    coordinator: info?.coordinatorType ?? null,
    deviceCount: inventory?.devices.length ?? null,
    groupCount: inventory?.groups.length ?? null,
    deviceIds: inventory
      ? [
          ...inventory.devices.map((device) => device.ieee),
          ...inventory.groups.flatMap((group) => groupDeviceId(inventory, group) ?? []),
        ]
      : [],
    pairingOpen: status === 'online' && (info?.permitJoinEnd ?? 0) > Date.now(),
  };
}

export interface DeviceInfo {
  bridgeId: number;
  address: string;
  networkAddress: number | null;
  manufacturer: string | null;
  model: string | null;
  description: string | null;
  powerSource: string | null;
  /** ISO time of the last report, when one was seen. */
  lastHeard: string | null;
  linkQuality: number | null;
  supportsFirmwareUpdates: boolean;
}

export function deviceInfo(connection: BridgeConnection, device: Z2mDevice): DeviceInfo {
  const values = connection.states.get(device.name);
  const seen = values?.['last_seen'];
  const heard = typeof seen === 'string' || typeof seen === 'number' ? new Date(seen).getTime() : NaN;
  const last = Number.isFinite(heard) ? heard : connection.heard.get(device.name);
  const quality = values?.['linkquality'];
  return {
    bridgeId: connection.config.id,
    address: device.ieee,
    networkAddress: device.networkAddress,
    manufacturer: device.definition?.vendor ?? device.manufacturer,
    model: device.definition?.model ?? device.modelId,
    description: device.definition?.description ?? null,
    powerSource: device.powerSource,
    lastHeard: last ? new Date(last).toISOString() : null,
    linkQuality: typeof quality === 'number' ? quality : null,
    supportsFirmwareUpdates: device.definition?.supportsOta === true,
  };
}
