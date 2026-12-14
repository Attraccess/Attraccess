import { createPrivateKey, createPublicKey, sign, verify, type KeyObject } from 'node:crypto';
import { z } from 'zod';
import { canonicalJson } from './canonical-json';
import { KEY_LIST_FORMAT, KEY_LIST_MAX_KEYS, KEY_LIST_SIGNATURE_CONTEXT } from './constants';

export const keyListEntrySchema = z.strictObject({
  /** Stable id of the license. Extending or changing a license issues a new key with the same `lid`. */
  lid: z.string().min(1).max(100),
  /** The Licenso token. */
  key: z.string().min(1).max(10_000),
});

export const keyListPayloadSchema = z.strictObject({
  format: z.literal(KEY_LIST_FORMAT),
  v: z.literal(1),
  instanceId: z.string().min(1).max(100),
  /** Only goes up, per instance. */
  version: z.number().int().positive(),
  issuedAt: z.string().min(1).max(40),
  keys: z.array(keyListEntrySchema).max(KEY_LIST_MAX_KEYS),
});

export type KeyListEntry = z.infer<typeof keyListEntrySchema>;
export type KeyListPayload = z.infer<typeof keyListPayloadSchema>;

export type KeyListFailure = 'malformed' | 'bad-signature' | 'invalid-payload';
export type KeyListVerification = { ok: true; payload: KeyListPayload } | { ok: false; reason: KeyListFailure };

const PKCS8_ED25519_PREFIX = Buffer.from('302e020100300506032b657004220420', 'hex');
const SPKI_ED25519_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

/** The Licenso key format: 32 raw bytes, base64url. Accepts a Buffer too. */
function toBytes(key: string | Uint8Array): Buffer {
  return typeof key === 'string' ? Buffer.from(key, 'base64url') : Buffer.from(key);
}

function privateKeyObject(privateKey: string | Uint8Array): KeyObject {
  const seed = toBytes(privateKey);
  if (seed.length !== 32) throw new Error('The Ed25519 private key must be 32 bytes');
  return createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: 'der', type: 'pkcs8' });
}

function publicKeyObject(publicKey: string | Uint8Array): KeyObject {
  const raw = toBytes(publicKey);
  if (raw.length !== 32) throw new Error('The Ed25519 public key must be 32 bytes');
  return createPublicKey({ key: Buffer.concat([SPKI_ED25519_PREFIX, raw]), format: 'der', type: 'spki' });
}

function signedMessage(canonicalPayload: string): Buffer {
  return Buffer.from(`${KEY_LIST_SIGNATURE_CONTEXT}${canonicalPayload}`, 'utf8');
}

/**
 * Signs a key list. The result is `<base64url canonical payload>.<base64url signature>`; the signature covers the
 * domain-separation prefix and the canonical payload. Throws on an invalid payload.
 */
export function signKeyList(payload: KeyListPayload, privateKey: string | Uint8Array): string {
  const parsed = keyListPayloadSchema.parse(payload);
  const canonical = canonicalJson(parsed);
  const signature = sign(null, signedMessage(canonical), privateKeyObject(privateKey));
  return `${Buffer.from(canonical, 'utf8').toString('base64url')}.${signature.toString('base64url')}`;
}

/** Checks the signature first, then the payload. Never throws. */
export function verifyKeyList(token: string, publicKey: string | Uint8Array): KeyListVerification {
  try {
    const parts = token.split('.');
    if (parts.length !== 2 || !parts[0] || !parts[1]) return { ok: false, reason: 'malformed' };
    const canonical = Buffer.from(parts[0], 'base64url').toString('utf8');
    const signature = Buffer.from(parts[1], 'base64url');
    if (!verify(null, signedMessage(canonical), publicKeyObject(publicKey), signature)) {
      return { ok: false, reason: 'bad-signature' };
    }
    let json: unknown;
    try {
      json = JSON.parse(canonical);
    } catch {
      return { ok: false, reason: 'invalid-payload' };
    }
    const parsed = keyListPayloadSchema.safeParse(json);
    // Only what the server would have signed: a list in another text form is not ours.
    if (!parsed.success || canonicalJson(parsed.data) !== canonical) return { ok: false, reason: 'invalid-payload' };
    return { ok: true, payload: parsed.data };
  } catch {
    return { ok: false, reason: 'malformed' };
  }
}
