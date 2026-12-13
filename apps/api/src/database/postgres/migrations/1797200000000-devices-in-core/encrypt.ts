// How the server encrypts login data, as it was when this migration was written. A copy on purpose: what the migration
// writes must not change when the product changes.
import { createCipheriv, hkdfSync, randomBytes } from 'node:crypto';

const SALT = Buffer.from('attraccess.encryption.salt', 'utf8');
const INFO = Buffer.from('attraccess|aes-256-gcm|content-encryption', 'utf8');

/** `v1.` and, as base64url, the 12 bytes of the IV, the encrypted text and its 16 bytes of authentication. */
export function encryptorFor(secret: string): (text: string) => string {
  const key = Buffer.from(hkdfSync('sha256', Buffer.from(secret.trim(), 'utf8'), SALT, INFO, 32));
  return (text) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', key, iv);
    const encrypted = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
    return `v1.${Buffer.concat([iv, encrypted, cipher.getAuthTag()]).toString('base64url')}`;
  };
}
