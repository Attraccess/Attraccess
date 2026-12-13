// Turns what a device sent into the value of a state. What does not fit is unavailable with a reason, never 0 or off.
import type { CustomDeviceStateDefinition } from '@attraccess/application-models';
import {
  deviceReading,
  unavailableReading,
  type DeviceReading,
  type DeviceValue,
} from '@attraccess/plugins-backend-sdk';
import { textOf, valueAt, type DeviceText } from './value-path';

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
const DATE = /^\d{4}-\d{2}-\d{2}/;
/** Seconds since 1970 stay below this for thousands of years; milliseconds passed it in 1973. */
const FIRST_MILLISECONDS = 100_000_000_000;

const USUAL_ON = ['on', 'true', '1'];
const USUAL_OFF = ['off', 'false', '0'];

function numberOf(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  return typeof value === 'string' && NUMBER.test(value.trim()) ? Number(value.trim()) : null;
}

const means = (text: string, wanted: string | null, usual: readonly string[]): boolean =>
  wanted === null ? usual.includes(text.toLowerCase()) : text === wanted.trim();

function booleanOf({ onValue, offValue }: CustomDeviceStateDefinition, value: unknown): boolean | null {
  const text = textOf(value)?.trim();
  if (text === undefined) return null;
  if (means(text, onValue, USUAL_ON)) return true;
  return means(text, offValue, USUAL_OFF) ? false : null;
}

function dateOf(value: unknown): string | null {
  const amount = numberOf(value);
  const time =
    amount !== null
      ? amount * (Math.abs(amount) < FIRST_MILLISECONDS ? 1_000 : 1)
      : typeof value === 'string' && DATE.test(value.trim())
        ? Date.parse(value.trim())
        : NaN;
  const date = new Date(time);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

function converted(state: CustomDeviceStateDefinition, value: unknown): DeviceValue | null {
  switch (state.type) {
    case 'number': {
      const amount = numberOf(value);
      // 12 digits take the binary noise out of 1234 × 0.001.
      return amount === null || state.factor === null ? amount : Number((amount * state.factor).toPrecision(12));
    }
    case 'boolean':
      return booleanOf(state, value);
    case 'enum': {
      const text = textOf(value)?.trim();
      return state.options.find(({ match }) => match.trim() === text)?.value ?? null;
    }
    case 'datetime':
      return dateOf(value);
    default:
      return textOf(value);
  }
}

/** The reading of a state in a text the device sent. `known`: the reading before, whose value stays the last known. */
export function readingOf(
  state: CustomDeviceStateDefinition,
  text: string | DeviceText,
  details: Pick<DeviceReading, 'observedAt'> & Partial<Pick<DeviceReading, 'freshness'>>,
  known: DeviceReading | null = null,
): DeviceReading {
  const found = valueAt(text, state.path);
  const value = 'value' in found ? converted(state, found.value) : null;
  if (value !== null) return deviceReading(value, { unit: state.unit, ...details });
  return unavailableReading('reason' in found ? found.reason : 'value_invalid', known, { unit: state.unit });
}
