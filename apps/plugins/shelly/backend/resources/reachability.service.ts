// Whether a Shelly answers now, for the resource page tile (ATT-1556). The tile polls, so the probe is bounded: a short
// timeout, a few devices at once across all callers and one cached answer per device and address for a while.
import { Inject, Injectable } from '@nestjs/common';
import { ShellyProbeService } from '../devices/discovery/probe.service';
import type { ShellyReachability } from '../../resource-devices-types';

export const REACHABILITY_TIMEOUT_MS = 3000;
export const REACHABILITY_CACHE_MS = 30_000;
export const REACHABILITY_PARALLEL = 4;

export interface ReachabilityResult {
  reachability: ShellyReachability;
  error: string | null;
  checkedAt: string;
}

interface Target {
  id: number;
  ipAddress: string;
}

interface CacheEntry {
  ipAddress: string;
  /** When the probe started (it may wait for a free slot first); null while it waits. */
  startedAt: number | null;
  settled: boolean;
  result: Promise<ReachabilityResult>;
}

/**
 * The probes of every caller share `REACHABILITY_PARALLEL` slots, so several tiles polling at once still probe at most
 * that many devices together. A probe running or answered recently is shared per device and address; an answer is
 * kept `REACHABILITY_CACHE_MS` from the moment its probe started, then dropped, so a deleted device does not stay.
 */
@Injectable()
export class ShellyReachabilityService {
  private readonly cache = new Map<number, CacheEntry>();
  private running = 0;
  private readonly waiting: (() => void)[] = [];
  /** The clock; replaceable in tests. */
  clock: () => number = () => Date.now();

  constructor(@Inject(ShellyProbeService) private readonly probes: ShellyProbeService) {}

  /** One result per target, in order. */
  check(targets: readonly Target[]): Promise<ReachabilityResult[]> {
    this.evictExpired();
    return Promise.all(targets.map((target) => this.cached(target)));
  }

  private isFresh(entry: CacheEntry): boolean {
    return !entry.settled || this.clock() - (entry.startedAt ?? 0) < REACHABILITY_CACHE_MS;
  }

  private evictExpired(): void {
    for (const [id, entry] of this.cache) {
      if (!this.isFresh(entry)) this.cache.delete(id);
    }
  }

  private cached(target: Target): Promise<ReachabilityResult> {
    const entry = this.cache.get(target.id);
    if (entry && entry.ipAddress === target.ipAddress && this.isFresh(entry)) return entry.result;
    const fresh = { ipAddress: target.ipAddress, startedAt: null, settled: false } as CacheEntry;
    fresh.result = this.run(fresh);
    this.cache.set(target.id, fresh);
    return fresh.result;
  }

  private async run(entry: CacheEntry): Promise<ReachabilityResult> {
    await this.acquire();
    entry.startedAt = this.clock();
    try {
      return await this.probe(entry.ipAddress);
    } finally {
      entry.settled = true;
      this.release();
    }
  }

  private async acquire(): Promise<void> {
    if (this.running < REACHABILITY_PARALLEL) {
      this.running++;
      return;
    }
    // The slot is handed over by `release`, so `running` stays counted.
    await new Promise<void>((resolve) => this.waiting.push(resolve));
  }

  private release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.running--;
  }

  private async probe(ipAddress: string): Promise<ReachabilityResult> {
    const checkedAt = new Date(this.clock()).toISOString();
    try {
      await this.probes.probe(ipAddress, REACHABILITY_TIMEOUT_MS);
      return { reachability: 'online', error: null, checkedAt };
    } catch (error) {
      return { reachability: 'offline', error: error instanceof Error ? error.message : String(error), checkedAt };
    }
  }
}
