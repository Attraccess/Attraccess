import { isValidRange } from '../networkRestriction/networkRange';

const WORDS = new Set(['', 'true', 'false', 'off', 'none', 'no']);
const PRESETS = new Set(['loopback', 'linklocal', 'uniquelocal']);

/** Mirrors the API's check: a hop count, on or off, or a comma-separated list of addresses, networks and presets. */
export function isValidTrustProxy(value: string): boolean {
  const trimmed = value.trim();
  if (WORDS.has(trimmed.toLowerCase()) || /^\d+$/.test(trimmed)) return true;
  return trimmed
    .split(',')
    .map((entry) => entry.trim())
    .every((entry) => PRESETS.has(entry.toLowerCase()) || isValidRange(entry));
}
