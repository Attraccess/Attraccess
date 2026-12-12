import { READER_UI_LIMITS, READER_UI_RESERVED_STATUS_STRINGS } from '@attraccess/plugins-backend-sdk';
import { makeStringLVGLReady } from '../../common/text/latin1';

export type ReaderUiRejectReason =
  | 'invalid-shape'
  | 'unknown-slot'
  | 'unknown-component'
  | 'bad-enum'
  | 'too-many-nodes'
  | 'too-deep'
  | 'slot-budget'
  | 'payload-too-large'
  | 'text-too-long'
  | 'label-too-long'
  | 'bad-id'
  | 'core-string-spoof'
  | 'danger-lock'
  | 'button-in-slot'
  | 'too-many-choices';

export type ReaderUiValidation<T> = { ok: true; value: T } | { ok: false; reason: ReaderUiRejectReason };

export class Reject extends Error {
  constructor(public readonly reason: ReaderUiRejectReason) {
    super(reason);
  }
}

export const ID_RE = READER_UI_LIMITS.idPattern;

export function utf8Bytes(value: unknown): number {
  return Buffer.byteLength(JSON.stringify(value) ?? '', 'utf8');
}

/** Transliterates to Latin-1 first so byte and character counts match what the reader gets. */
export function sanitizeUiText(text: string): string {
  return makeStringLVGLReady(text.replace(/[\r\n\t]+/g, ' '));
}

/** Lower case, all whitespace (incl. NBSP and other Unicode spaces) collapsed, ends stripped of non-letters. */
function normalizeStatusText(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\s\p{Zs}\u200b-\u200d\u2060]+/gu, ' ')
    .replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
}

/**
 * Equal to a reserved core status string after normalization ("Access granted ✓", "MAINTENANCE!").
 * Longer texts that only start with a status word ("Available until 14:00") are fine.
 */
export function isCoreStatusString(text: string): boolean {
  const normalized = normalizeStatusText(text);
  return READER_UI_RESERVED_STATUS_STRINGS.includes(normalized);
}

export function checkText(text: unknown, max: number, tooLong: ReaderUiRejectReason): string {
  if (typeof text !== 'string' || text.length === 0) throw new Reject('invalid-shape');
  const clean = sanitizeUiText(text);
  if (Array.from(clean).length > max) throw new Reject(tooLong);
  if (isCoreStatusString(clean)) throw new Reject('core-string-spoof');
  return clean;
}

export function checkEnum<T extends string>(value: unknown, allowed: readonly T[], optional = true): T | undefined {
  if (value === undefined && optional) return undefined;
  if (typeof value !== 'string' || !(allowed as readonly string[]).includes(value)) throw new Reject('bad-enum');
  return value as T;
}

export function checkInt(value: unknown, min: number, max: number): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new Reject('invalid-shape');
  }
  return value;
}

export function compact<T extends Record<string, unknown>>(obj: T): T {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as T;
}

export function run<T>(fn: () => T): ReaderUiValidation<T> {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    if (error instanceof Reject) return { ok: false, reason: error.reason };
    throw error;
  }
}
