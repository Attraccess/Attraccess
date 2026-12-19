/**
 * The SSH host-key types Attraccess pins on a controller, and the single `HostKeyAlgorithms` value that admits each.
 * RSA is used only with rsa-sha2-512/256 signatures, never SHA-1 `ssh-rsa`; DSS is never used.
 */
export type HostKeyFamily = 'ed25519' | 'ecdsa' | 'rsa';

export const PINNABLE_HOST_KEY_TYPES: Readonly<
  Record<string, { family: HostKeyFamily; label: string; algorithms: string }>
> = {
  'ssh-ed25519': { family: 'ed25519', label: 'Ed25519', algorithms: 'ssh-ed25519' },
  'ecdsa-sha2-nistp256': { family: 'ecdsa', label: 'ECDSA', algorithms: 'ecdsa-sha2-nistp256' },
  'ecdsa-sha2-nistp384': { family: 'ecdsa', label: 'ECDSA', algorithms: 'ecdsa-sha2-nistp384' },
  'ecdsa-sha2-nistp521': { family: 'ecdsa', label: 'ECDSA', algorithms: 'ecdsa-sha2-nistp521' },
  'ssh-rsa': { family: 'rsa', label: 'RSA', algorithms: 'rsa-sha2-512,rsa-sha2-256' },
};

/** The `ssh-keyscan -t` list for every pinnable type. */
export const PINNABLE_HOST_KEY_SCAN_TYPES = 'ed25519,ecdsa,rsa';

export function isPinnableHostKeyType(type: string): boolean {
  return Object.hasOwn(PINNABLE_HOST_KEY_TYPES, type);
}
