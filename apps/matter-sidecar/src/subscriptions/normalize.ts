/**
 * Turns matter.js values into bounded JSON: 64-bit numbers become decimal strings when they do not fit a JSON number,
 * bytes become hex, enums stay numbers. A value that would exceed the bounds is refused rather than cut, so a consumer
 * never sees half a list as if it were the whole list.
 */
const MAX_STRING = 1_024;
const MAX_LIST = 64;
const MAX_KEYS = 64;
const MAX_DEPTH = 6;

export type Normalized = { ok: true; value: unknown } | { ok: false };

const REFUSED: Normalized = { ok: false };

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('hex');
}

export function toJsonValue(value: unknown, depth = 0): Normalized {
  if (depth > MAX_DEPTH) return REFUSED;
  if (value === undefined || value === null) return { ok: true, value: null };
  switch (typeof value) {
    case 'boolean':
      return { ok: true, value };
    case 'number':
      return Number.isFinite(value) ? { ok: true, value } : REFUSED;
    case 'bigint':
      return {
        ok: true,
        value:
          value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)
            ? Number(value)
            : value.toString(),
      };
    case 'string':
      return value.length <= MAX_STRING ? { ok: true, value } : REFUSED;
    case 'object':
      return objectValue(value, depth);
    default:
      return REFUSED;
  }
}

function objectValue(value: object, depth: number): Normalized {
  if (value instanceof Date) return { ok: true, value: value.toISOString() };
  if (value instanceof Uint8Array)
    return value.byteLength * 2 <= MAX_STRING ? { ok: true, value: hex(value) } : REFUSED;
  if (value instanceof ArrayBuffer) return objectValue(new Uint8Array(value), depth);
  if (Array.isArray(value)) {
    if (value.length > MAX_LIST) return REFUSED;
    const items: unknown[] = [];
    for (const item of value) {
      const normalized = toJsonValue(item, depth + 1);
      if (!normalized.ok) return REFUSED;
      items.push(normalized.value);
    }
    return { ok: true, value: items };
  }
  const entries = Object.entries(value).filter(([, entry]) => typeof entry !== 'function');
  if (entries.length > MAX_KEYS) return REFUSED;
  const record: Record<string, unknown> = {};
  for (const [key, entry] of entries) {
    if (entry === undefined) continue;
    const normalized = toJsonValue(entry, depth + 1);
    if (!normalized.ok) return REFUSED;
    record[key] = normalized.value;
  }
  return { ok: true, value: record };
}

/** Event data as a JSON record, or null when the event carries none or it does not fit. */
export function toEventData(payload: unknown): Record<string, unknown> | null {
  if (payload === undefined || payload === null || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const normalized = toJsonValue(payload);
  if (!normalized.ok) return null;
  const record = normalized.value as Record<string, unknown>;
  return JSON.stringify(record).length <= 8 * MAX_STRING ? record : null;
}
