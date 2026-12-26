// Everything a bridge publishes is untrusted: these read it field by field.
export type Json = Record<string, unknown>;

export const record = (value: unknown): Json | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Json) : null;

export const array = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

export const text = (value: unknown, max = 500): string | null =>
  typeof value === 'string' && value !== '' ? value.slice(0, max) : null;

export const integer = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) ? value : null;

export const finite = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

export function parseJson(payload: Buffer | string): unknown {
  try {
    return JSON.parse(payload.toString()) as unknown;
  } catch {
    return undefined;
  }
}
