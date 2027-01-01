import type { PinnedHostKey } from './host-identity';

/**
 * Host keys whose fingerprint matched the pinned one a moment ago. Scanning a controller for its key before every command
 * takes half a second and more, and a setup runs two dozen of them. This only saves the scan: SSH itself still accepts
 * nothing but this key on every connection.
 */
const KEEP_MS = 10 * 60_000;
const verified = new Map<string, { key: PinnedHostKey; until: number }>();
const entry = (host: string, fingerprint: string) => `${host} ${fingerprint}`;

/** The key that was verified for this pin. */
export function verifiedKey(host: string, fingerprint: string): PinnedHostKey | undefined {
  const found = verified.get(entry(host, fingerprint));
  return found && found.until > Date.now() ? found.key : undefined;
}

export function rememberVerifiedKey(host: string, fingerprint: string, key: PinnedHostKey): void {
  for (const [name, { until }] of verified) if (until <= Date.now()) verified.delete(name);
  verified.set(entry(host, fingerprint), { key, until: Date.now() + KEEP_MS });
}

/** After a refused connection, so that the next one looks at the controller again. */
export function forgetVerifiedKey(host: string, fingerprint: string): void {
  verified.delete(entry(host, fingerprint));
}
