/** Test helper: throwaway release keys made up for one test run. */
import { generateKeyPairSync, sign, type KeyObject } from 'node:crypto';
import { canonicalJson, RELEASE_SIGNATURE_CONTEXT } from './update-signature';

export function throwawayKey() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  return { publicKey: publicKey.export({ format: 'jwk' }).x as string, privateKey };
}

/** A token over `payload` as it is given: tests also need ones the signer would never write. */
export function signText(text: string, privateKey: KeyObject): string {
  const signature = sign(null, Buffer.from(`${RELEASE_SIGNATURE_CONTEXT}${text}`), privateKey);
  return `${Buffer.from(text).toString('base64url')}.${signature.toString('base64url')}`;
}

export function signPayload(payload: unknown, privateKey: KeyObject): string {
  return signText(canonicalJson(payload), privateKey);
}
