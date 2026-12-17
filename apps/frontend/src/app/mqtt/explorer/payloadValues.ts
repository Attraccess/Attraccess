import { addValuePathStep } from '@attraccess/application-models';

export type ValueType = 'boolean' | 'number' | 'text';

/** A place in a message that can be a state. */
export interface PayloadValue {
  /** As the device definition writes it, e.g. `ENERGY.Power`; null for the whole message. */
  path: string | null;
  sample: string;
  type: ValueType;
}

const MAX_VALUES = 100;
const ON_OFF = new Set(['true', 'false', 'on', 'off']);

export function typeOfText(text: string): ValueType {
  const trimmed = text.trim();
  if (ON_OFF.has(trimmed.toLowerCase())) return 'boolean';
  return trimmed !== '' && Number.isFinite(Number(trimmed)) ? 'number' : 'text';
}

/** Adds the values of a JSON value to `found`, stopping once it holds as many as are wanted. */
function collectLeaves(value: unknown, path: string, found: PayloadValue[]): void {
  if (found.length >= MAX_VALUES) return;
  if (value === null || typeof value !== 'object') {
    const sample = String(value);
    found.push({ path, sample, type: typeOfText(sample) });
    return;
  }
  const entries = Array.isArray(value) ? value.entries() : Object.entries(value);
  for (const [step, entry] of entries) {
    if (found.length >= MAX_VALUES) return;
    const place = addValuePathStep(path, step);
    if (place !== null) collectLeaves(entry, place, found);
  }
}

/** The whole message first, then the first 100 values of a JSON message that a path can name. */
export function payloadValues(payload: string | null): PayloadValue[] {
  const text = payload ?? '';
  const whole: PayloadValue = { path: null, sample: text, type: typeOfText(text) };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed === null || typeof parsed !== 'object') return [whole];
    // A large message is only walked until enough values are found.
    const leaves: PayloadValue[] = [];
    collectLeaves(parsed, '', leaves);
    return [whole, ...leaves];
  } catch {
    return [whole];
  }
}
