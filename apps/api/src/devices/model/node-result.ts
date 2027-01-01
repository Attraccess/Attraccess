// The object each device node puts under its label: the contract flows are built on.
import type {
  DeviceActionOutcome,
  DeviceHealthState,
  DeviceReading,
  DeviceStateRef,
  DeviceText,
  DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { Observation } from './condition';
import type { DeviceModel } from './device-model';
import type { DeviceRef } from './node-config';

export type DeviceResult = { provider: string; deviceId: string; deviceName: string; part: string | null };

export type StateResult = DeviceResult & DeviceReading & { state: string; stale: boolean };
export type StateChangedResult = StateResult & { previousValue: DeviceValue | null; observation: Observation };

export type EventResult = DeviceResult & {
  event: string;
  eventId: string | null;
  data: Record<string, unknown>;
  observedAt: string;
  observation: 'live' | 'recovered';
};

export type HealthResult = DeviceResult & {
  health: DeviceHealthState;
  /** Null for the first health found after a start of Attraccess or an interruption. */
  previousHealth: DeviceHealthState | null;
  reason: string | null;
  since: string | null;
};

export type WaitOutcome = 'matched' | 'timeout' | 'failed';

export type PartResult = {
  part: string;
  outcome: DeviceActionOutcome;
  reason: string | null;
  /** The reason in both languages, when the provider gave a sentence. */
  reasonText?: DeviceText;
  data: unknown;
};
export type ControlResult = DeviceResult & {
  action: string;
  outcome: DeviceActionOutcome;
  reason: string | null;
  /** The reason in both languages, when the provider gave a sentence. */
  reasonText?: DeviceText;
  data: unknown;
  parts?: PartResult[];
};

export const deviceResult = (
  { provider, deviceId }: DeviceRef,
  name: string | null | undefined,
  part: string | null,
): DeviceResult => ({ provider, deviceId, deviceName: name ?? deviceId, part });

export function stateResult(
  device: DeviceRef,
  { part, state }: DeviceStateRef,
  reading: DeviceReading,
  name: string | null | undefined,
): StateResult {
  const { available, value, unit, observedAt, freshness, quality, reason, lastKnown } = reading;
  return {
    ...deviceResult(device, name, part),
    state,
    available,
    value,
    unit,
    observedAt,
    freshness,
    stale: freshness === 'stale' || reason === 'stale',
    quality,
    reason,
    lastKnown,
  };
}

export const nameOf = (model: DeviceModel | null): string | null => model?.description?.name ?? null;
