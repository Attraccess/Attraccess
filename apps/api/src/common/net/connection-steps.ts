import * as net from 'node:net';

/** The shortest time one resolved address gets in the TCP step, however many there are. */
export const MIN_ADDRESS_TIMEOUT_MS = 1_000;

export class StepTimeout extends Error {
  constructor(ms: number) {
    super(`ETIMEDOUT: no answer within ${Math.round(ms / 1000)} s`);
  }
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
