// What a saved device node uses of its device. Settings of another kind can be left over in its data: only those the
// node really reads count.
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { deviceNodeKindOf } from '../flow/device-node-kind';
import { partOf } from '../model/device-model';
import {
  actionKeyOf,
  deviceRefOf,
  eventKeyOf,
  labelOf,
  partKeyOf,
  partKeysOf,
  stateRefOf,
  waitForOf,
  type DeviceRef,
} from '../model/node-config';
import type { SavedDeviceNode } from './device-flow-lookup.port';

export type NodeUse = {
  node: SavedDeviceNode;
  /** Null while no device is selected. */
  device: DeviceRef | null;
  label: string | null;
  parts: string[];
  state: string | null;
  event: string | null;
  action: string | null;
};

export type UseFilter = { part?: string; state?: string; event?: string; action?: string };

/** Why something a node names is not there. */
export const MISSING_REASONS = [
  'provider_missing',
  'provider_unavailable',
  'device_missing',
  'part_missing',
  'state_missing',
  'event_missing',
  'action_missing',
] as const;
export type MissingReason = (typeof MISSING_REASONS)[number];

export function useOf(node: SavedDeviceNode): NodeUse {
  const { data } = node;
  const kind = deviceNodeKindOf(node.type);
  const common = { node, device: deviceRefOf(data), label: labelOf(data), state: null, event: null, action: null };
  if (kind === 'health') return { ...common, parts: [] };
  if (kind === 'control') return { ...common, parts: partKeysOf(data), action: actionKeyOf(data) };
  const part = partKeyOf(data);
  const parts = part ? [part] : [];
  const forEvent = kind === 'event' || (kind === 'wait' && waitForOf(data) === 'event');
  return forEvent
    ? { ...common, parts, event: eventKeyOf(data) }
    : { ...common, parts, state: stateRefOf(data)?.state ?? null };
}

export const matches = (use: NodeUse, { part, state, event, action }: UseFilter): boolean =>
  (part === undefined || use.parts.includes(part)) &&
  (state === undefined || use.state === state) &&
  (event === undefined || use.event === event) &&
  (action === undefined || use.action === action);

/** The first thing the node names that the device does not have; null when all of it is there. */
export function missingIn(device: DeviceDescription | null, use: NodeUse): MissingReason | null {
  if (!device) return 'device_missing';
  for (const key of use.parts) {
    const part = partOf(device, key);
    if (!part) return 'part_missing';
    const lacks = (offered: readonly { key: string }[], wanted: string | null) =>
      wanted !== null && !offered.some((candidate) => candidate.key === wanted);
    if (lacks(part.states, use.state)) return 'state_missing';
    if (lacks(part.events, use.event)) return 'event_missing';
    if (lacks(part.actions, use.action)) return 'action_missing';
  }
  return null;
}

export type DeviceUses = { device: DeviceRef; uses: NodeUse[] };

export const deviceKeyOf = ({ provider, deviceId }: DeviceRef): string => JSON.stringify([provider, deviceId]);

/** The devices the nodes name, each once with its nodes. A node without a device is left out. */
export function usesByDevice(uses: readonly NodeUse[]): DeviceUses[] {
  const devices = new Map<string, DeviceUses>();
  for (const use of uses) {
    if (!use.device) continue;
    const entry = devices.get(deviceKeyOf(use.device)) ?? { device: use.device, uses: [] };
    entry.uses.push(use);
    devices.set(deviceKeyOf(use.device), entry);
  }
  return [...devices.values()];
}
