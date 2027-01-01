import { PluginStorageUniqueViolation } from '@attraccess/plugins-backend-sdk';
import { randomUUID } from 'node:crypto';
import type { CommissioningOperationGuard } from './operation-guard';
import type { WagoStorage } from '../storage';
import { leaseEnd } from '../storage/lease';

/** The lease of a setup. The host key of a controller changes during it, so the address names the lease. */
export const setupLock = (address: string) => `setup:${address}`;

/**
 * Lease table shared by setups, updates, connection changes and removals, keyed by pinned device identity. Every state
 * transition is a compare-and-set `update`, so two replicas never both own a device.
 */
export class WagoDeviceOperations {
  constructor(private readonly table: WagoStorage['deviceOperations']) {}
  async acquire(fingerprint: string, owner: string, now: number, until: number): Promise<boolean> {
    if (!(await this.table.get(fingerprint))) {
      try {
        await this.table.insert({ fingerprint });
      } catch (error) {
        // A concurrent acquire created the row first; the compare-and-set below decides ownership.
        if (!(error instanceof PluginStorageUniqueViolation)) throw error;
      }
    }
    const claimed = await this.table.update(
      {
        and: [
          { fingerprint },
          { or: [{ owner: null }, { leaseUntil: { isNull: true } }, { leaseUntil: { lt: new Date(now) } }] },
        ],
      },
      { owner, leaseUntil: new Date(until) },
    );
    return claimed === 1;
  }
  /** Extends a held lease; false when another owner took it over. */
  async renew(fingerprint: string, owner: string, until: number): Promise<boolean> {
    return (await this.table.update({ fingerprint, owner }, { leaseUntil: new Date(until) })) === 1;
  }
  async assertOwned(fingerprint: string, owner: string, now = Date.now()): Promise<void> {
    const row = await this.table.findOne({ where: { fingerprint, owner } });
    if (!row || leaseEnd(row.leaseUntil) <= now) throw new Error('Controller operation ownership lost');
  }
  async release(fingerprint: string, owner: string): Promise<void> {
    await this.table.update({ fingerprint, owner }, { owner: null, leaseUntil: null });
  }
}

export const LEASE_MS = 60_000;
export const HEARTBEAT_MS = 5_000;

export interface ControllerLock extends CommissioningOperationGuard {
  /** True once another instance took a lease over. */
  lost(): boolean;
}

export const BUSY: unique symbol = Symbol('controller-busy');

/**
 * Runs `work` while no setup, update, connection change or removal touches the controller, on this instance or
 * another. A setup is locked by its address (`setupLock`), everything else also by the controller's host key. Returns
 * `BUSY` without running `work` when one of the keys is taken.
 */
export async function withControllerLock<T>(
  table: WagoStorage['deviceOperations'],
  {
    keys,
    limitMs,
    abort = new AbortController(),
    onBeat,
  }: { keys: string[]; limitMs: number; abort?: AbortController; onBeat?: () => Promise<void> },
  work: (lock: ControllerLock) => Promise<T>,
): Promise<T | typeof BUSY> {
  const operations = new WagoDeviceOperations(table);
  const owner = randomUUID();
  const held: string[] = [];
  const release = async () => {
    for (const key of held) await operations.release(key, owner);
  };
  for (const key of new Set(keys)) {
    if (!(await operations.acquire(key, owner, Date.now(), Date.now() + LEASE_MS))) {
      await release();
      return BUSY;
    }
    held.push(key);
  }
  let lost = false;
  const deadline = Date.now() + limitMs;
  const timeout = setTimeout(() => abort.abort(), limitMs).unref();
  const heartbeat = setInterval(() => {
    void (async () => {
      for (const key of held)
        if (!(await operations.renew(key, owner, Date.now() + LEASE_MS))) {
          lost = true;
          abort.abort();
        }
      await onBeat?.();
    })().catch(() => undefined);
  }, HEARTBEAT_MS);
  try {
    return await work({
      signal: abort.signal,
      deadline,
      lost: () => lost,
      assertOwned: async () => {
        abort.signal.throwIfAborted();
        for (const key of held) await operations.assertOwned(key, owner);
      },
    });
  } finally {
    clearInterval(heartbeat);
    clearTimeout(timeout);
    await release();
  }
}
