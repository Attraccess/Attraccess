// Which of the devices a flow node of the old `custom` provider belongs to now.
import type { DeviceKind, Json, Unit } from './split-definition';

/** What the nodes of one old device can be sent to. */
export interface DeviceRoute {
  /** The ID the nodes name. */
  original: string;
  devices: { id: string; kind: DeviceKind; units: Pick<Unit, 'states' | 'events' | 'actions'> }[];
  /** The device that kept the old ID: it takes what cannot be told. */
  keeper: number;
}

export interface Routed {
  provider: DeviceKind;
  deviceId: string;
  /** The node names nothing that tells the half it belongs to. */
  unresolved: boolean;
}

type Needs = { list: 'states' | 'events' | 'actions'; key: unknown } | null;

/** What a node names of its device, by node type. A health node names none: it is about the device as a whole. */
function needsOf(type: string, data: Json): Needs {
  if (type === 'output.device.control') return { list: 'actions', key: data.action };
  if (type === 'input.device.event') return { list: 'events', key: data.event };
  if (type === 'processing.device.wait' && data.waitFor === 'event') return { list: 'events', key: data.event };
  const named = ['input.device.state-changed', 'processing.device.read-state', 'processing.device.wait'];
  return named.includes(type) ? { list: 'states', key: data.state } : null;
}

/** A device that is gone: only an MQTT device has events. */
export const missingDeviceKind = (type: string, data: Json): DeviceKind =>
  needsOf(type, data)?.list === 'events' ? 'mqtt' : 'http';

export function routeNode(route: DeviceRoute, type: string, data: Json): Routed {
  const [only] = route.devices;
  if (route.devices.length === 1) return { provider: only.kind, deviceId: only.id, unresolved: false };
  const needs = needsOf(type, data);
  const found =
    needs && typeof needs.key === 'string'
      ? route.devices.find(({ units }) => units[needs.list].has(needs.key as string))
      : undefined;
  const target = found ?? route.devices[route.keeper];
  return { provider: target.kind, deviceId: target.id, unresolved: found === undefined };
}
