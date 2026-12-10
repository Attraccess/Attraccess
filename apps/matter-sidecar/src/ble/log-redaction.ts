import { Logger } from '@matter/main';

const REDACTED = '[redacted]';
const secrets = new Set<string>();
const wrapped = new WeakSet<object>();

/** Replaces every registered secret in a log line. */
export function redact(text: string): string {
  let result = text;
  for (const secret of secrets) if (secret.length > 0) result = result.split(secret).join(REDACTED);
  return result;
}

function wrapDestinations(): void {
  const destinations = Logger.destinations as unknown as Record<
    string,
    { write: (text: string, message: unknown) => void }
  >;
  for (const name of Object.keys(destinations)) {
    const destination = destinations[name];
    if (!destination || wrapped.has(destination)) continue;
    const write = destination.write.bind(destination);
    destination.write = (text, message) => write(redact(text), message);
    wrapped.add(destination);
  }
}

/**
 * Keeps `values` out of matter.js's own log output while a Bluetooth commissioning runs: matter.js names the SSID in
 * some messages, and nothing may ever print the Wi-Fi credentials. Returns the function that forgets them again.
 */
export function redactMatterLogs(values: readonly string[]): () => void {
  wrapDestinations();
  const added = values.filter((value) => value.length > 0 && !secrets.has(value));
  for (const value of added) secrets.add(value);
  return () => {
    for (const value of added) secrets.delete(value);
  };
}
