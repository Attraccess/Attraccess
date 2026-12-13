// Keeps one Shelly observed (ATT-1566): how long to wait between tries, and when to stop trying. What "observed" means is
// up to the generation: a connection the device reports on (Gen2+) or a poll (Gen1).
import type { DeviceCredentialsService } from '../devices/credentials/service';
import { AdminPasswordUnavailableException } from '../devices/device-errors';
import type { IdentifiedDevice } from '../devices/registry/service';
import type { ButtonEvent } from '../state/button-events';

export interface WatcherEvents {
  onStatus(status: unknown): void;
  onEvent(event: ButtonEvent): void;
  /** The device gives no status now; the next one tells what it is, not what changed. Said again for each failed try. */
  onUnavailable(error: unknown): void;
}

export const RETRY_MAX_MS = 60_000;

export interface WatcherContext {
  device: IdentifiedDevice;
  credentials: Pick<DeviceCredentialsService, 'withCredentials' | 'callDevice'>;
  events: WatcherEvents;
  /** Names a problem for the log, once per phase without a status. */
  log(message: string): void;
}

export abstract class DeviceWatcher {
  private stopped = false;
  private reachable: boolean | null = null;
  private wake: (() => void) | null = null;

  constructor(
    protected readonly context: WatcherContext,
    private readonly retryMinMs: number,
  ) {}

  /** Observes until something fails, calling `report` for each status and `settled` once the device proved stable. */
  protected abstract observe(settled: () => void): Promise<void>;

  start(): void {
    void this.run();
  }

  stop(): void {
    this.stopped = true;
    this.wake?.();
  }

  protected get isStopped(): boolean {
    return this.stopped;
  }

  protected report(status: unknown): void {
    if (this.stopped) return;
    this.reachable = true;
    this.context.events.onStatus(status);
  }

  protected reportEvent(event: ButtonEvent): void {
    if (!this.stopped) this.context.events.onEvent(event);
  }

  /** Waits, or returns early when the watcher stops or `interrupt` is called. */
  protected sleep(ms: number): Promise<void> {
    if (this.stopped) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => this.wake?.(), ms);
      timer.unref();
      this.wake = () => {
        clearTimeout(timer);
        this.wake = null;
        resolve();
      };
    });
  }

  protected interrupt(): void {
    this.wake?.();
  }

  private async run(): Promise<void> {
    let failures = 0;
    while (!this.stopped) {
      try {
        await this.observe(() => (failures = 0));
      } catch (error) {
        this.unavailable(error);
        // Retrying without the right password only makes the device refuse more (HTTP 429): a new one starts over.
        if (error instanceof AdminPasswordUnavailableException) return;
      }
      const delay = Math.min(RETRY_MAX_MS, this.retryMinMs * 2 ** Math.min(failures, 10));
      failures++;
      // Up to a quarter less, so devices that went away together do not all come back at once.
      await this.sleep(delay * (1 - Math.random() / 4));
    }
  }

  private unavailable(error: unknown): void {
    if (this.stopped) return;
    if (this.reachable !== false) {
      this.context.log(`Shelly device "${this.context.device.name}" is not observed: ${messageOf(error)}`);
    }
    this.reachable = false;
    this.context.events.onUnavailable(error);
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));
