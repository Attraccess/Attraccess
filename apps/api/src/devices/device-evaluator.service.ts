// Which providers this instance starts flows for. Several API instances can run on one database, and each of them sees
// the same device change: only the one that holds a provider's lock judges it. An instance competes for it while the
// provider is ready here and somebody needs it.
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import {
  DEVICE_EVALUATION_LOCK,
  type DeviceEvaluationLease,
  type DeviceEvaluationLock,
} from './device-evaluation-lock.port';
import { DeviceProviderRegistry } from './provider-registry.service';

const COMPETE_EVERY_MS = 5_000;

type Seat = { lease: DeviceEvaluationLease | null; competing: boolean };

@Injectable()
export class DeviceEvaluatorService implements OnModuleDestroy {
  private readonly logger = new Logger(DeviceEvaluatorService.name);
  private readonly seats = new Map<string, Seat>();
  private readonly listeners = new Set<(provider: string, holds: boolean) => void>();
  private wanted: ReadonlySet<string> = new Set();
  private readonly timer: NodeJS.Timeout;
  private readonly stop: () => void;
  private closed = false;

  constructor(
    private readonly registry: DeviceProviderRegistry,
    @Inject(DEVICE_EVALUATION_LOCK) private readonly lock: DeviceEvaluationLock,
  ) {
    this.stop = registry.onChange(({ kind, key }) => {
      if (kind !== 'changed') void this.settle(key);
    });
    this.timer = setInterval(() => this.settleAll(), COMPETE_EVERY_MS);
    this.timer.unref?.();
  }

  async onModuleDestroy(): Promise<void> {
    this.closed = true;
    this.stop();
    clearInterval(this.timer);
    const leases = [...this.seats.values()].map(({ lease }) => lease);
    this.seats.clear();
    await Promise.allSettled(leases.map((lease) => lease?.release()));
  }

  /** The providers whose devices start flows. Others need no lock. */
  want(providers: ReadonlySet<string>): void {
    this.wanted = providers;
    this.settleAll();
  }

  holds(provider: string): boolean {
    return this.seats.get(provider)?.lease != null;
  }

  onChange(listener: (provider: string, holds: boolean) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private settleAll(): void {
    for (const provider of new Set([...this.wanted, ...this.seats.keys()])) void this.settle(provider);
  }

  private shouldHold(provider: string): boolean {
    return !this.closed && this.wanted.has(provider) && this.registry.get(provider)?.ready === true;
  }

  /** Takes or gives back one provider's lock, as it should be now. Never throws. */
  private async settle(provider: string): Promise<void> {
    const seat = this.seats.get(provider) ?? { lease: null, competing: false };
    if (seat.competing) return;
    if (!this.shouldHold(provider)) {
      this.seats.delete(provider);
      if (seat.lease) {
        this.notify(provider, false);
        await seat.lease.release().catch(() => undefined);
      }
      return;
    }
    if (seat.lease) return;
    this.seats.set(provider, seat);
    seat.competing = true;
    try {
      const lease = await this.lock.tryAcquire(provider, () => this.lost(provider, seat));
      if (!lease) return;
      // No longer wanted meanwhile, or the instance is stopping.
      if (!this.shouldHold(provider) || this.seats.get(provider) !== seat) {
        await lease.release().catch(() => undefined);
        return;
      }
      seat.lease = lease;
      this.notify(provider, true);
    } catch (error) {
      this.logger.warn(`The lock for the devices of "${provider}" could not be asked for: ${String(error)}`);
    } finally {
      seat.competing = false;
    }
  }

  private lost(provider: string, seat: Seat): void {
    if (seat.lease === null) return;
    seat.lease = null;
    this.logger.warn(`This instance no longer starts flows from the devices of "${provider}": it lost the lock.`);
    if (this.seats.get(provider) === seat) this.notify(provider, false);
  }

  private notify(provider: string, holds: boolean): void {
    for (const listener of [...this.listeners]) listener(provider, holds);
  }
}
