// Whether a Shelly answers now, for the resource page tile (ATT-1556). The tile polls, so the probe is bounded: a short
// timeout, a few devices at once and one cached answer per device and address for a while.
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
  at: number;
  result: Promise<ReachabilityResult>;
}

@Injectable()
export class ShellyReachabilityService {
  private readonly cache = new Map<number, CacheEntry>();

  constructor(@Inject(ShellyProbeService) private readonly probes: ShellyProbeService) {}

  /** One result per target, in order; at most `REACHABILITY_PARALLEL` probes run at once. */
  async check(targets: readonly Target[], now = Date.now()): Promise<ReachabilityResult[]> {
    const results: ReachabilityResult[] = new Array(targets.length);
    let next = 0;
    const worker = async () => {
      while (next < targets.length) {
        const index = next++;
        results[index] = await this.cached(targets[index], now);
      }
    };
    await Promise.all(Array.from({ length: Math.min(REACHABILITY_PARALLEL, targets.length) }, worker));
    return results;
  }

  /** A probe still running or answered recently is shared, so concurrent tiles do not each probe the device. */
  private cached(target: Target, now: number): Promise<ReachabilityResult> {
    const entry = this.cache.get(target.id);
    if (entry && entry.ipAddress === target.ipAddress && now - entry.at < REACHABILITY_CACHE_MS) return entry.result;
    const result = this.probe(target.ipAddress);
    this.cache.set(target.id, { ipAddress: target.ipAddress, at: now, result });
    return result;
  }

  private async probe(ipAddress: string): Promise<ReachabilityResult> {
    const checkedAt = new Date().toISOString();
    try {
      await this.probes.probe(ipAddress, REACHABILITY_TIMEOUT_MS);
      return { reachability: 'online', error: null, checkedAt };
    } catch (error) {
      return { reachability: 'offline', error: error instanceof Error ? error.message : String(error), checkedAt };
    }
  }
}
