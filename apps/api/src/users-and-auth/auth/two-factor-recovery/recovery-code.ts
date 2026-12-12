import { randomInt } from 'node:crypto';

/** No 0/O, 1/I/L: a code read off a screen or paper cannot be mistaken. 31 characters. */
export const RECOVERY_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const RECOVERY_CODE_LENGTH = 10;
export const RECOVERY_CODES_PER_USER = 10;

/** A fresh code, formatted `XXXXX-XXXXX`. */
export function generateRecoveryCode(): string {
  let raw = '';
  for (let i = 0; i < RECOVERY_CODE_LENGTH; i += 1)
    raw += RECOVERY_CODE_ALPHABET[randomInt(RECOVERY_CODE_ALPHABET.length)];
  return `${raw.slice(0, 5)}-${raw.slice(5)}`;
}

/** Input ignores case, spaces and hyphens. Returns null when the rest cannot be a recovery code. */
export function normalizeRecoveryCode(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input.replace(/[\s-]+/g, '').toUpperCase();
  if (normalized.length !== RECOVERY_CODE_LENGTH) return null;
  for (const char of normalized) if (!RECOVERY_CODE_ALPHABET.includes(char)) return null;
  return normalized;
}
