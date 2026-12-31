// The values of a printer as the device framework reads them. Unknown is unavailable, never 0.
import {
  deviceReading,
  MAIN_DEVICE_PART,
  unavailableReading,
  type DeviceReading,
  type DeviceStateReading,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import type { PrinterSnapshot } from '../drivers/contract';
import { DEVICE_STATES } from './describe';

/** The counters Attraccess keeps itself: readable also while the printer is switched off. */
export interface Counters {
  /** Null while the material of a print is unknown. */
  materialGrams: number | null;
  printHours: number;
}

/** Printers report temperatures to many places (19.09375). */
const degrees = (value: number | null): number | null => (value === null ? null : Math.round(value * 10) / 10);

function valueOf(key: string, snapshot: PrinterSnapshot, now: Date): DeviceValue | null {
  switch (key) {
    case 'state':
      return snapshot.state;
    case 'progress':
      return snapshot.progress;
    case 'remaining':
      return snapshot.remainingSeconds === null ? null : Math.ceil(snapshot.remainingSeconds / 60);
    case 'finishAt':
      return snapshot.remainingSeconds === null || snapshot.state !== 'printing'
        ? null
        : new Date(Math.round((now.getTime() + snapshot.remainingSeconds * 1000) / 60_000) * 60_000).toISOString();
    case 'layer':
      return snapshot.layer;
    case 'totalLayers':
      return snapshot.totalLayers;
    case 'fileName':
      return snapshot.job?.fileName ?? null;
    case 'nozzle':
    case 'bed':
    case 'chamber':
      return degrees(snapshot.temperatures[key]);
    case 'light':
      return snapshot.light;
    case 'error':
      return snapshot.faults.find((fault) => fault.severity !== 'info')?.text.en ?? null;
    default:
      return null;
  }
}

export function readingOf(key: string, snapshot: PrinterSnapshot, counters: Counters, now: Date): DeviceReading {
  const state = DEVICE_STATES.find((item) => item.key === key);
  const unit = state?.unit || null;
  const observedAt = now.toISOString();
  if (key === 'materialUsed' || key === 'printHours') {
    const value = key === 'materialUsed' ? counters.materialGrams : counters.printHours;
    return value === null
      ? unavailableReading('not_reported', null, { unit })
      : deviceReading(value, { unit, observedAt });
  }
  if (!snapshot.online) return unavailableReading('device_unreachable', null, { unit });
  const value = valueOf(key, snapshot, now);
  if (value !== null) return deviceReading(value, { unit, observedAt });
  // No error is a fact, not an unknown.
  if (key === 'error') return unavailableReading('nothing_yet', null, { unit });
  return unavailableReading('not_reported', null, { unit });
}

export const allReadings = (snapshot: PrinterSnapshot, counters: Counters, now: Date): DeviceStateReading[] =>
  DEVICE_STATES.map(({ key }) => ({
    part: MAIN_DEVICE_PART,
    state: key,
    reading: readingOf(key, snapshot, counters, now),
  }));
