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

function leavesOf(value: unknown, path: string): PayloadValue[] {
  if (value === null || typeof value !== 'object') {
    const sample = String(value);
    return [{ path, sample, type: typeOfText(sample) }];
  }
  const entries = Array.isArray(value) ? [...value.entries()] : Object.entries(value);
  return entries.flatMap(([step, entry]) => {
    const place = addValuePathStep(path, step);
    return place === null ? [] : leavesOf(entry, place);
  });
}

/** The whole message first, then every value of a JSON message that a path can name. */
export function payloadValues(payload: string | null): PayloadValue[] {
  const text = payload ?? '';
  const whole: PayloadValue = { path: null, sample: text, type: typeOfText(text) };
  try {
    const parsed = JSON.parse(text) as unknown;
    if (parsed === null || typeof parsed !== 'object') return [whole];
    return [whole, ...leavesOf(parsed, '')].slice(0, MAX_VALUES);
  } catch {
    return [whole];
  }
}
