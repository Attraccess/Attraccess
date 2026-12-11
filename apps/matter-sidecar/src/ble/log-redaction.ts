import { Bytes, Logger } from '@matter/main';

const REDACTED = '[redacted]';
/** How deep a logged value is searched for a secret; anything deeper counts as holding one. */
const MAX_DEPTH = 8;

/** Each registered secret with its forms, longest first, so a secret inside another is never left half visible. */
let patterns: string[] = [];
let matcher: RegExp | undefined;
const secrets = new Map<string, number>();
const wrapped = new WeakSet<object>();

/** The forms a secret appears in: as text, and as matter.js prints bytes (`Bytes.toHex`, also upper case). */
function formsOf(secret: string): string[] {
  const hex = Bytes.toHex(Bytes.fromString(secret));
  return [secret, hex, hex.toUpperCase()];
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function rebuild(): void {
  patterns = [...new Set([...secrets.keys()].flatMap(formsOf))].sort((a, b) => b.length - a.length);
  matcher = patterns.length > 0 ? new RegExp(patterns.map(escape).join('|'), 'g') : undefined;
}

/**
 * Replaces every registered secret in a log line. Every occurrence goes, however short the secret: a one-letter SSID
 * garbles matter.js's lines while its session runs, which is the price of never printing it (the sidecar runs matter.js
 * at level ERROR, so few lines are affected).
 */
export function redact(text: string): string {
  const current = matcher;
  if (!current) return text;
  // One pass, and the markers already in the text are kept: redacting twice changes nothing.
  return text
    .split(REDACTED)
    .map((part) => part.replace(current, REDACTED))
    .join(REDACTED);
}

const holdsSecret = (text: string) => patterns.some((pattern) => text.includes(pattern));

/** Whether a logged value (text, bytes, or anything holding them) carries a secret. Too deep counts as yes. */
function carriesSecret(value: unknown, depth = 0, seen = new WeakSet<object>()): boolean {
  if (typeof value === 'string') return holdsSecret(value);
  if (value === null || typeof value !== 'object') return false;
  if (ArrayBuffer.isView(value)) return holdsSecret(Bytes.toHex(Bytes.of(value as Uint8Array)));
  if (seen.has(value)) return false;
  if (depth >= MAX_DEPTH) return true;
  seen.add(value);
  if (value instanceof Map || value instanceof Set) {
    return [...value.entries()].some((entry) => carriesSecret(entry, depth + 1, seen));
  }
  return Reflect.ownKeys(value).some((key) =>
    carriesSecret((value as Record<PropertyKey, unknown>)[key], depth + 1, seen),
  );
}

/**
 * The message as destinations receive it: a value that carries a secret is replaced (text is redacted in place), and
 * a message that carries none is passed on as it is.
 */
function redactMessage<T extends { values: unknown[] }>(message: T): T {
  if (patterns.length === 0 || !message.values.some((value) => carriesSecret(value))) return message;
  const values = message.values.map((value) => {
    if (typeof value === 'string') return redact(value);
    return carriesSecret(value) ? REDACTED : value;
  });
  return { ...message, values };
}

type Destination = {
  add: (message: { values: unknown[] }) => void;
  write: (text: string, message: { values: unknown[] }) => void;
};

/**
 * Wraps each matter.js log destination: `add` gets the redacted message (so a destination that keeps or formats the
 * raw message sees no secret either), `write` redacts the formatted text too.
 */
function wrapDestinations(): void {
  const destinations = Logger.destinations as unknown as Record<string, Destination>;
  for (const name of Object.keys(destinations)) {
    const destination = destinations[name];
    if (!destination || wrapped.has(destination)) continue;
    const { add, write } = destination;
    destination.add = function (message) {
      add.call(this, redactMessage(message));
    };
    destination.write = function (text, message) {
      write.call(this, redact(text), redactMessage(message));
    };
    wrapped.add(destination);
  }
}

/**
 * Keeps `values` out of matter.js's own log output while a Bluetooth commissioning runs: matter.js names the SSID in
 * some messages (and prints it as hex as the network ID), and nothing may ever print the Wi-Fi credentials. Covers the
 * destinations that exist when it is called. Returns the function that forgets them again.
 */
export function redactMatterLogs(values: readonly string[]): () => void {
  wrapDestinations();
  const added = [...new Set(values.filter((value) => value.length > 0))];
  for (const value of added) secrets.set(value, (secrets.get(value) ?? 0) + 1);
  rebuild();
  let forgotten = false;
  return () => {
    if (forgotten) return;
    forgotten = true;
    for (const value of added) {
      const count = (secrets.get(value) ?? 1) - 1;
      if (count > 0) secrets.set(value, count);
      else secrets.delete(value);
    }
    rebuild();
  };
}
