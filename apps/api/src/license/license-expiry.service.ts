import { Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown } from '@nestjs/common';
import { EventEmitter2, OnEvent } from '@nestjs/event-emitter';
import { LICENSE_KEY_CHANGED_EVENT, type LicenseKeyChangeOrigin } from '../settings/constants';
import { LicenseService } from './license.service';

/** `setTimeout` overflows past about 24.8 days; longer waits are cut into steps of this length. */
export const MAX_EXPIRY_TIMER_MS = 24 * 60 * 60 * 1000;
/** Fires a moment after the expiry, so the verifier sees the key as expired. */
const EXPIRY_GRACE_MS = 1_000;
/** When the keys could not be read (the database was away), the next try. */
export const EXPIRY_RETRY_MS = 5 * 60 * 1000;

/**
 * A license key that expires while the API runs stops granting its benefits at once. This waits for the earliest
 * expiry of all stored keys, manual and managed, and then announces a license change, so the plugin restart logic runs
 * without waiting for the next restart.
 */
@Injectable()
export class LicenseExpiryService implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(LicenseExpiryService.name);
  private timer: NodeJS.Timeout | null = null;
  private stopped = false;
  private generation = 0;

  constructor(
    private readonly licenseService: LicenseService,
    private readonly eventEmitter: EventEmitter2,
  ) {}

  onApplicationBootstrap(): void {
    void this.schedule();
  }

  onApplicationShutdown(): void {
    this.stopped = true;
    this.clear();
  }

  @OnEvent(LICENSE_KEY_CHANGED_EVENT)
  onLicenseKeyChanged(): Promise<void> {
    return this.schedule();
  }

  /** Reschedules for the earliest future expiry. Exposed for tests. */
  async schedule(now: () => number = Date.now): Promise<void> {
    this.clear();
    const generation = ++this.generation;
    let expiries: number[];
    try {
      expiries = (await this.licenseService.getLicenseKeyStates())
        .map((key) => (key.expiresAt ? Date.parse(key.expiresAt) : NaN))
        .filter((time) => Number.isFinite(time));
    } catch (error) {
      if (this.stopped || generation !== this.generation) return;
      this.logger.warn(
        `Could not read the license keys to schedule their expiry (${(error as Error)?.name}); trying again in ` +
          `${EXPIRY_RETRY_MS / 60_000} minutes.`,
      );
      this.timer = setTimeout(() => void this.schedule(now), EXPIRY_RETRY_MS);
      this.timer.unref?.();
      return;
    }
    // A newer schedule (or the shutdown) took over while the keys were read.
    if (this.stopped || generation !== this.generation) return;
    const upcoming = expiries.filter((time) => time + EXPIRY_GRACE_MS > now());
    if (upcoming.length === 0) return;
    const earliest = Math.min(...upcoming);
    const wait = Math.min(earliest - now() + EXPIRY_GRACE_MS, MAX_EXPIRY_TIMER_MS);
    this.timer = setTimeout(() => this.fire(earliest, now), wait);
    this.timer.unref?.();
  }

  private fire(earliest: number, now: () => number): void {
    this.timer = null;
    // Licenso refuses a key only once its expiry second is over; a timer that fired early must not report it yet.
    if (now() >= earliest + EXPIRY_GRACE_MS) {
      this.logger.log('A license key expired; re-evaluating the license.');
      // The listeners (this one included) reschedule for the next expiry. Every API node notices the expiry itself, so
      // it is not passed on to the others.
      const origin: LicenseKeyChangeOrigin = 'expired';
      this.eventEmitter.emit(LICENSE_KEY_CHANGED_EVENT, origin);
    } else {
      // Only the 24 h cap elapsed.
      void this.schedule(now);
    }
  }

  private clear(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }
}
