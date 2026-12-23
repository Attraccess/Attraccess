import { ExecutionContext, HttpException, HttpStatus } from '@nestjs/common';
import type { Response } from 'express';
import { FixedWindowCounterStore, WindowCounterEntry } from './fixed-window-counter';

/** One named limit: at most `limit` units per `windowMs` and key. */
export interface FixedWindowLimit {
  limit: number;
  windowMs: number;
}

/** One unit to count: the limit and the key it counts for. */
export interface LimitedKey<Name extends string> {
  name: Name;
  key: string;
}

/** The units one `take` counted, each with the window it was counted in. */
export type TakenUnits<Name extends string> = ReadonlyArray<LimitedKey<Name> & { window: WindowCounterEntry }>;

export type TakeResult<Name extends string> =
  { allowed: true; taken: TakenUnits<Name> } | { allowed: false; retryAfterSeconds: number };

/**
 * The counting behind the in-memory, per-key fixed-window rate limits (MCP, form photos, requests that send mail). A
 * guard picks the limit and the key of a request and calls `hit`. A caller that may have to undo the count, or that
 * checks several limits at once, uses `take`. Each limit has its own store, so evicting one limit's stale windows
 * never resets another limit with a longer window. State is per process.
 */
export class KeyedFixedWindowLimiter<Name extends string> {
  private readonly counters = new Map<Name, FixedWindowCounterStore<string, WindowCounterEntry>>();

  constructor(
    private readonly limits: Record<Name, FixedWindowLimit>,
    private readonly maxEntries = 10_000,
  ) {}

  /** Counts `cost` units for the key under the limit; over the limit it sets `Retry-After` and throws 429. */
  hit(context: ExecutionContext, name: Name, key: string, cost = 1): void {
    const { limit, windowMs } = this.limits[name];
    const counters = this.store(name);
    const now = Date.now();
    let entry = counters.get(key);
    if (!entry || now - entry.firstAt >= windowMs) {
      counters.evict((candidate) => now - candidate.firstAt >= windowMs);
      entry = { count: 0, firstAt: now };
      counters.set(key, entry);
    }
    entry.count += cost;
    if (entry.count > limit) {
      const retryAfter = Math.max(1, Math.ceil((entry.firstAt + windowMs - now) / 1000));
      context.switchToHttp().getResponse<Response>().setHeader('Retry-After', String(retryAfter));
      throw new HttpException('Too many requests', HttpStatus.TOO_MANY_REQUESTS);
    }
  }

  /**
   * Counts one unit under each given limit, or none at all when any of them is used up: a refused attempt costs
   * nothing. Synchronous, so parallel requests cannot pass the check together.
   */
  take(units: ReadonlyArray<LimitedKey<Name>>): TakeResult<Name> {
    const now = Date.now();
    const waits = units.map(({ name, key }) => {
      const window = this.openWindow(name, key, now);
      const { limit, windowMs } = this.limits[name];
      return window && window.count >= limit ? window.firstAt + windowMs - now : 0;
    });
    const longestWait = Math.max(0, ...waits);
    if (longestWait > 0) return { allowed: false, retryAfterSeconds: Math.ceil(longestWait / 1000) };

    const taken = units.map(({ name, key }) => {
      let window = this.openWindow(name, key, now);
      if (!window) {
        const store = this.store(name);
        store.evict((candidate) => now - candidate.firstAt >= this.limits[name].windowMs);
        window = { count: 0, firstAt: now };
        store.set(key, window);
      }
      window.count += 1;
      return { name, key, window };
    });
    return { allowed: true, taken };
  }

  /** Undoes a `take` whose action did not happen. A window that was forgotten or replaced since is left alone. */
  giveBack(taken: TakenUnits<Name>): void {
    for (const { name, key, window } of taken) {
      if (this.store(name).get(key) === window && window.count > 0) window.count -= 1;
    }
  }

  /** Clears the windows of the key under the given limits. */
  forget(names: ReadonlyArray<Name>, key: string): void {
    for (const name of names) this.store(name).delete(key);
  }

  /** Forgets every window (tests that share one application between cases). */
  reset(): void {
    this.counters.clear();
  }

  private openWindow(name: Name, key: string, now: number): WindowCounterEntry | undefined {
    const window = this.store(name).get(key);
    return window && now - window.firstAt < this.limits[name].windowMs ? window : undefined;
  }

  private store(name: Name): FixedWindowCounterStore<string, WindowCounterEntry> {
    let store = this.counters.get(name);
    if (!store) {
      store = new FixedWindowCounterStore<string, WindowCounterEntry>(this.maxEntries);
      this.counters.set(name, store);
    }
    return store;
  }
}
