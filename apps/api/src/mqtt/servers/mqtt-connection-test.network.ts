import * as net from 'node:net';
import * as tls from 'node:tls';
import * as mqtt from 'mqtt';

/** The shortest time one resolved address gets in the TCP step, however many there are. */
export const MIN_ADDRESS_TIMEOUT_MS = 1_000;

export const BROKER_CLOSED_MESSAGE =
  'The broker closed the connection without accepting the login (a TLS port, or a refused client?)';

export class StepTimeout extends Error {
  constructor(ms: number) {
    super(`ETIMEDOUT: no answer within ${Math.round(ms / 1000)} s`);
  }
}

export function errorText(error: unknown): string {
  if (error instanceof Error) return error.message || (error as { code?: string }).code || error.name;
  return String(error);
}

/** The host without the brackets an IPv6 address needs in a URL (`[::1]` → `::1`). */
export function bareHost(host: string): string {
  return host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host;
}

/** Runs `work`, giving up after `ms`; what it opened is closed through the signal either way. */
export async function within<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new StepTimeout(ms)), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
}

export type OpenTcp = (host: string, port: number, signal: AbortSignal) => Promise<void>;

export const openTcp: OpenTcp = (host, port, signal) => {
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host, port });
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('connect', () => {
      end();
      resolve();
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
  });
};

/**
 * The first address that accepts a connection; the error of the first one when none does. Each address gets its
 * share of what is left of `budgetMs`, at least 1 s, so an address that never answers leaves time for the next.
 */
export async function firstReachable(
  addresses: readonly string[],
  port: number,
  budgetMs: number,
  signal: AbortSignal,
  open: OpenTcp = openTcp,
): Promise<string> {
  const deadline = Date.now() + budgetMs;
  let firstError: unknown;
  for (const [index, address] of addresses.entries()) {
    if (signal.aborted) break;
    const share = Math.max(MIN_ADDRESS_TIMEOUT_MS, (deadline - Date.now()) / (addresses.length - index));
    try {
      await within(share, (own) => open(address, port, AbortSignal.any([own, signal])));
      return address;
    } catch (error) {
      firstError ??= error;
    }
  }
  throw firstError ?? new StepTimeout(budgetMs);
}

export function handshake(options: tls.ConnectionOptions, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    const socket = tls.connect(options);
    const end = () => socket.destroy();
    signal.addEventListener('abort', end, { once: true });
    socket.once('secureConnect', () => {
      const protocol = socket.getProtocol();
      end();
      resolve(protocol ?? 'TLS');
    });
    socket.once('error', (error) => {
      end();
      reject(error);
    });
    socket.once('close', () => reject(new Error('The connection closed during the TLS handshake')));
  });
}

/** CONNECT and CONNACK, then a clean disconnect. A broker that closes without a CONNACK fails at once. */
export function mqttLogin(url: string, options: mqtt.IClientOptions, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const client = mqtt.connect(url, options);
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      client.on('error', () => undefined);
      if (error) {
        client.end(true);
        reject(error);
      } else {
        // A clean disconnect, so the broker does not publish a last will.
        client.end(false, () => resolve());
      }
    };
    signal.addEventListener('abort', () => finish(new Error('The login was cancelled')), { once: true });
    client.once('connect', () => finish());
    // A refused login comes as an error first; a close alone (reconnect is off) means no CONNACK came at all.
    client.once('error', (error) => finish(error));
    client.once('close', () => finish(new Error(BROKER_CLOSED_MESSAGE)));
  });
}

/**
 * Bounds DNS lookups of connection tests on this instance. `dns.lookup` runs on libuv's small thread pool, which fs
 * and crypto share, and a lookup can hold a thread for half a minute after the test gave up on it: a slot is free
 * again only when the lookup itself settles.
 */
export class LookupSlots {
  private inUse = 0;

  constructor(readonly max: number) {}

  /** A slot, or null when every slot is taken. Occupy it with the lookup, or release it when no lookup runs. */
  take(): { occupy<T>(lookup: Promise<T>): Promise<T>; release(): void } | null {
    if (this.inUse >= this.max) return null;
    this.inUse++;
    let freed = false;
    let occupied = false;
    const free = () => {
      if (freed) return;
      freed = true;
      this.inUse--;
    };
    return {
      occupy: (lookup) => {
        occupied = true;
        lookup.then(free, free);
        return lookup;
      },
      release: () => {
        if (!occupied) free();
      },
    };
  }
}
