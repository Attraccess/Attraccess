// One value as the Shelly state nodes pass it on: the `shelly` object of their payload. Its names are those of the Matter
// state nodes. Without a usable value `available` is false, `value` is null (never 0 or false) and `reason` says why.
import type { ShellyDevice } from '../devices/registry/storage';
import { readValue, type ComponentRef, type MissingReason, type Value, type ValueDefinition } from '../state/values';
import type { Target } from './state-config';

export type UnavailableReason =
  | MissingReason
  | 'device_unreachable'
  | 'timeout'
  | 'password_missing'
  | 'password_rejected'
  | 'generation_unknown'
  | 'device_error';

/** `device_read`: the device was asked. `subscription`: it reported the value itself. */
export type ReadingSource = 'device_read' | 'subscription';

export interface Reading {
  available: boolean;
  value: Value | null;
  unit: ValueDefinition['unit'];
  /** When Attraccess got the value, by its own clock; null when the device gave no answer. */
  observedAt: string | null;
  source: ReadingSource;
  reason: UnavailableReason | null;
  capability: ValueDefinition['key'];
  deviceId: number;
  component: ComponentRef;
  deviceName: string;
}

type Named = Pick<ShellyDevice, 'id' | 'name'>;

const base = (device: Named, { component, value }: Target) => ({
  unit: value.unit,
  capability: value.key,
  deviceId: device.id,
  component,
  deviceName: device.name,
});

/** The value in a status the device gave. */
export function readingOf(
  device: ShellyDevice & { generation: number },
  target: Target,
  { status, observedAt, source }: { status: unknown; observedAt: string; source: ReadingSource },
): Reading {
  const { value, reason } = readValue(device.generation, status, target.component, target.value.key);
  return { available: reason === null, value, reason, observedAt, source, ...base(device, target) };
}

/** The device gave no status at all. */
export function noReading(device: Named, target: Target, reason: UnavailableReason): Reading {
  return { available: false, value: null, reason, observedAt: null, source: 'device_read', ...base(device, target) };
}
