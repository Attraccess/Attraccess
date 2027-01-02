import { AUTHENTICATION_METHODS, type AuthenticationMethod } from '@attraccess/application-models';

/** Shared low-level projection primitives for audit policies. Never serialize caller objects directly. */

/** A domain name, as accepted for plugin domains and in audit queries. */
export const AUDIT_DOMAIN_NAME = '[a-z][a-z_]{0,31}';

export const positive = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) > 0;

export const uuid = (v: unknown): v is string =>
  typeof v === 'string' && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(v);

export const isAuthenticationMethod = (v: unknown): v is AuthenticationMethod =>
  (AUTHENTICATION_METHODS as readonly unknown[]).includes(v);

/**
 * A non-empty string of at most `maxLength` UTF-16 units without control characters (C0, DEL). Values that land in
 * audit details pass this, so input stored for later audit events (for example plugin reader names) is checked with
 * it on the way in.
 */
export const printable = (v: unknown, maxLength: number): v is string =>
  typeof v === 'string' &&
  v.length > 0 &&
  v.length <= maxLength &&
  ![...v].some((ch) => ch.charCodeAt(0) < 0x20 || ch.charCodeAt(0) === 0x7f);

export const oneOf =
  (...values: string[]) =>
  (v: unknown) =>
    values.includes(v as string);

/**
 * Copies an unknown value into a null-prototype object when it is a plain
 * record whose own enumerable string keys are exactly a subset of `allowed`.
 * Rejects class instances, arrays and accessor properties so caller objects are
 * never serialized or their accessors invoked.
 */
export function dataFields(value: unknown, allowed: readonly string[]): Record<string, unknown> | null {
  if (!value || typeof value !== 'object') return null;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return null;
  const keys = Reflect.ownKeys(value);
  if (keys.length > allowed.length) return null;
  const copy: Record<string, unknown> = Object.create(null);
  for (const key of keys) {
    if (typeof key !== 'string' || !allowed.includes(key)) return null;
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor || !('value' in descriptor)) return null;
    copy[key] = descriptor.value;
  }
  return copy;
}

/** Every audit details payload is bounded to this many UTF-8 bytes once serialized. */
export const AUDIT_DETAILS_BYTE_LIMIT = 4096;

export const withinDetailsLimit = (details: Record<string, unknown>): boolean =>
  Buffer.byteLength(JSON.stringify(details), 'utf8') <= AUDIT_DETAILS_BYTE_LIMIT;

/** Shortens `text` with a "..." suffix so that its JSON form takes at most `maxJsonBytes` UTF-8 bytes. */
export function fitAuditText(text: string, maxJsonBytes: number): string {
  if (Buffer.byteLength(JSON.stringify(text), 'utf8') <= maxJsonBytes) return text;

  const suffix = '...';
  let result = '';
  for (const character of text) {
    if (Buffer.byteLength(JSON.stringify(result + character + suffix), 'utf8') > maxJsonBytes) break;
    result += character;
  }
  return result + suffix;
}

/** Shortens free texts evenly so that they fit the details limit next to the `fixed` details. */
export function fitAuditTexts(
  texts: Record<string, string>,
  fixed: Record<string, string | number>,
): Record<string, string> {
  const emptyTexts = Object.fromEntries(Object.keys(texts).map((key) => [key, '']));
  const availableBytes =
    AUDIT_DETAILS_BYTE_LIMIT - Buffer.byteLength(JSON.stringify({ ...fixed, ...emptyTexts }), 'utf8');
  const maxJsonBytes = Math.floor(availableBytes / Object.keys(texts).length);
  return Object.fromEntries(Object.entries(texts).map(([key, text]) => [key, fitAuditText(text, maxJsonBytes)]));
}
