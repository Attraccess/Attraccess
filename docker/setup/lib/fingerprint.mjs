import { randomBytes, scryptSync } from 'node:crypto';

/** Recognises a password later without storing it. Slow and salted: the operator may still use it elsewhere. */
export function fingerprint(value, salt = randomBytes(16).toString('hex')) {
  return `${salt}:${scryptSync(value, salt, 32).toString('hex')}`;
}

export function matchesFingerprint(value, stored) {
  const [salt] = String(stored).split(':');
  return fingerprint(value, salt) === stored;
}
