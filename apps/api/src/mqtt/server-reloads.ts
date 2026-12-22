// Reloads an edited server's settings, and goes on trying while they cannot be loaded (ATT-1674). The connection is
// only replaced once the lookup answered, so a failing database never leaves a server without one.
import type { MqttServerRecord } from '@attraccess/application-models';

/** What a connection to a server is made of. */
export interface ConnectionTarget {
  server: MqttServerRecord;
  password: string | null;
}

/** As long as mqtt.js waits between its own attempts. */
export const RELOAD_RETRY_MS = 5000;

interface Reload {
  /** The wait before the next attempt. */
  timer?: ReturnType<typeof setTimeout>;
  /** Refreshes running for the server: they replace the connection themselves. */
  holds: number;
  failed: boolean;
}

interface Context<Settings> {
  /** Whether anything still needs a connection to the server. */
  isUsed(serverId: number): boolean;
  load(serverId: number): Promise<Settings>;
  apply(serverId: number, settings: Settings): Promise<void>;
  warn(message: string): void;
}

export class ServerReloads<Settings> {
  /** At most one per server: a newer change takes over. */
  private readonly pending = new Map<number, Reload>();

  constructor(private readonly context: Context<Settings>) {}

  /** Resolves after the first attempt. */
  start(serverId: number): Promise<void> {
    this.cancel(serverId);
    const reload: Reload = { holds: 0, failed: false };
    this.pending.set(serverId, reload);
    return this.attempt(serverId, reload);
  }

  /**
   * Keeps a pending reload from replacing a connection that is being refreshed. Call the result with whether the
   * refresh succeeded: then the reload is done, otherwise it goes on.
   */
  hold(serverId: number): (succeeded: boolean) => void {
    const reload = this.pending.get(serverId);
    if (!reload) return () => undefined;
    reload.holds++;
    clearTimeout(reload.timer);
    return (succeeded) => {
      reload.holds--;
      if (this.pending.get(serverId) !== reload) return;
      if (succeeded) this.cancel(serverId);
      else if (reload.holds === 0) this.schedule(serverId, reload);
    };
  }

  cancelAll(): void {
    for (const serverId of this.pending.keys()) this.cancel(serverId);
  }

  private cancel(serverId: number): void {
    clearTimeout(this.pending.get(serverId)?.timer);
    this.pending.delete(serverId);
  }

  private schedule(serverId: number, reload: Reload): void {
    clearTimeout(reload.timer);
    reload.timer = setTimeout(() => void this.attempt(serverId, reload), RELOAD_RETRY_MS);
  }

  /** Whether this reload was replaced, cancelled or held while it waited. */
  private isStale(serverId: number, reload: Reload): boolean {
    return this.pending.get(serverId) !== reload || reload.holds > 0;
  }

  private async attempt(serverId: number, reload: Reload): Promise<void> {
    if (this.isStale(serverId, reload)) return;
    if (!this.context.isUsed(serverId)) return this.cancel(serverId);
    let settings: Settings;
    try {
      settings = await this.context.load(serverId);
    } catch (error) {
      if (this.isStale(serverId, reload)) return;
      if (!reload.failed) {
        this.context.warn(
          `Looking up MQTT server ${serverId} after its settings changed failed, retrying every ` +
            `${RELOAD_RETRY_MS / 1000} s: ${(error as Error)?.message}`,
        );
      }
      reload.failed = true;
      this.schedule(serverId, reload);
      return;
    }
    if (this.isStale(serverId, reload)) return;
    this.pending.delete(serverId);
    try {
      await this.context.apply(serverId, settings);
    } catch (error) {
      this.context.warn(
        `MQTT server ${serverId} is not connected yet after its settings changed: ${(error as Error)?.message}`,
      );
    }
  }
}
