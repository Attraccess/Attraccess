/**
 * The signed description of a companion release. A token is `<base64url payload>.<base64url signature>`: the payload
 * is canonical JSON, and the Ed25519 signature covers a domain prefix followed by that text.
 *
 * Also used by tools/sign-release.mjs and scripts/checks/validate-api-assets.mjs through Node's type stripping: keep
 * this file free of relative imports and non-erasable syntax.
 */
import { createPublicKey, verify, type KeyObject } from 'node:crypto';

export const RELEASE_FORMAT = 'attraccess-companion-release';
export const RELEASE_SIGNATURE_CONTEXT = `${RELEASE_FORMAT}:v1\n`;

const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');
const MAX_TOKEN_LENGTH = 100_000;

export interface ReleaseFile {
  platform: string;
  arch: string;
  filename: string;
  size: number;
  sha256: string;
}

export interface Release {
  format: typeof RELEASE_FORMAT;
  v: 1;
  version: string;
  buildId: string;
  files: ReleaseFile[];
}

export type ReleaseVerification =
  { ok: true; release: Release } | { ok: false; reason: 'no-keys' | 'malformed' | 'bad-signature' | 'invalid-payload' };

/** JSON with object keys sorted and no whitespace: the same value always gives the same text. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const object = value as Record<string, unknown>;
  const entries = Object.keys(object)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(object[key])}`);
  return `{${entries.join(',')}}`;
}

/** Null unless `key` is 32 raw bytes in base64url. */
export function releasePublicKey(key: string | null): KeyObject | null {
  if (!key || !/^[A-Za-z0-9_-]{43}$/.test(key)) return null;
  return createPublicKey({
    key: Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(key, 'base64url')]),
    format: 'der',
    type: 'spki',
  });
}

function hasExactly(value: unknown, keys: string[]): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    Object.keys(value).sort().join() === [...keys].sort().join()
  );
}

const isText = (value: unknown): boolean => typeof value === 'string' && value.length > 0 && value.length <= 200;

function isReleaseFile(value: unknown): boolean {
  return (
    hasExactly(value, ['platform', 'arch', 'filename', 'size', 'sha256']) &&
    [value.platform, value.arch, value.filename].every(isText) &&
    Number.isSafeInteger(value.size) &&
    (value.size as number) > 0 &&
    typeof value.sha256 === 'string' &&
    /^[0-9a-f]{64}$/.test(value.sha256)
  );
}

function isRelease(value: unknown): value is Release {
  return (
    hasExactly(value, ['format', 'v', 'version', 'buildId', 'files']) &&
    value.format === RELEASE_FORMAT &&
    value.v === 1 &&
    typeof value.version === 'string' &&
    /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(value.version) &&
    isText(value.buildId) &&
    Array.isArray(value.files) &&
    value.files.length > 0 &&
    value.files.every(isReleaseFile)
  );
}

/** Checks the signature first, then the payload. Never throws. */
export function verifyRelease(token: unknown, publicKeys: readonly (string | null)[]): ReleaseVerification {
  try {
    const keys = publicKeys.map(releasePublicKey).filter((key): key is KeyObject => key !== null);
    if (!keys.length) return { ok: false, reason: 'no-keys' };
    if (typeof token !== 'string' || token.length > MAX_TOKEN_LENGTH) return { ok: false, reason: 'malformed' };
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
    const text = Buffer.from(parts[0], 'base64url').toString('utf8');
    const message = Buffer.from(`${RELEASE_SIGNATURE_CONTEXT}${text}`, 'utf8');
    const signature = Buffer.from(parts[1], 'base64url');
    if (!keys.some((key) => verify(null, message, key, signature))) return { ok: false, reason: 'bad-signature' };
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      return { ok: false, reason: 'invalid-payload' };
    }
    // Only what the signer writes: the same release in another text form is not accepted.
    if (!isRelease(payload) || canonicalJson(payload) !== text) return { ok: false, reason: 'invalid-payload' };
    return { ok: true, release: payload };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}
