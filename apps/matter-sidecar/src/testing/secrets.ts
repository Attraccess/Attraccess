// Test-only: the fabric's secret key material as it lies in the storage, to prove it appears nowhere else.
import { fromJson } from '@matter/main';
import type { MemoryStorageBackend } from '../storage/backend';

/**
 * The secret key material (root CA private key, operational private key, IPK) in every form a leak would take: hex as
 * matter.js holds it, upper-case hex and base64.
 */
export function storedSecrets(backend: MemoryStorageBackend): string[] {
  const found: Uint8Array[] = [];
  const visit = (value: unknown, field: string): void => {
    if (value instanceof Uint8Array) {
      if (/keyPair|privateKey|identityProtectionKey/i.test(field)) found.push(value);
      return;
    }
    if (value === null || typeof value !== 'object') return;
    for (const [key, inner] of Object.entries(value)) visit(inner, Array.isArray(value) ? field : `${field}.${key}`);
  };
  for (const [context, values] of backend.entries) {
    if (context !== 'controller.certificates' && context !== 'controller.fabrics') continue;
    for (const [key, raw] of values) visit(fromJson(raw), key);
  }
  // Public keys are stored beside the private ones and are no secret: private keys and the IPK are 32 and 16 bytes.
  return found
    .filter((bytes) => bytes.length === 32 || bytes.length === 16)
    .map((bytes) => Buffer.from(bytes))
    .flatMap((bytes) => [bytes.toString('hex'), bytes.toString('hex').toUpperCase(), bytes.toString('base64')]);
}
