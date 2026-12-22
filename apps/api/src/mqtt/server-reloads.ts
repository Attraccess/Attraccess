// Reloads an edited server's settings, and goes on trying while they cannot be loaded (ATT-1674). The connection is
// only replaced once the lookup answered, so an edit during a database failure never leaves a server without one.
import type { MqttServerRecord } from '@attraccess/application-models';

/** Everything from the database a connection needs. */
export interface LoadedServer {
  server: MqttServerRecord;
  password: string | null;
}

/** The same as the `reconnectPeriod` of the shared connections. */
export const RELOAD_RETRY_MS = 5000;

interface Reload {
  /** The wait before the next attempt. */
  timer?: ReturnType<typeof setTimeout>;
  /** The latest attempt: what an earlier one still finds out is ignored. */
  attempt: number;
  /** Running refreshes this reload waits for: they replace the connection themselves. */
  refreshes: number;
  /** A refresh failed: its connection is still wanted, even if nothing else shows a use of the server. */
  isWanted: boolean;
  hasWarned: boolean;
}

interface Context {
  /** Whether anything still needs a connection to the server. */
  isUsed(serverId: number): boolean;
  /** Null for a server that does not exist. */
  load(serverId: number): Promise<LoadedServer | null>;
  /** Replaces the connection, or ends it when the server is gone. */
  apply(serverId: number, loaded: LoadedServer | null): Promise<void>;
  warn(message: string): void;
}

export class ServerReloads {
  /** At most one per server: a newer change takes over. */
  private readonly pending = new Map<number, Reload>();

  constructor(private readonly context: Context) {}

  /** Resolves after the first attempt. */
  start(serverId: number): Promise<void> {
    const isWanted = this.pending.get(serverId)?.isWanted ?? false;
    this.cancel(serverId);
    const reload: Reload = { attempt: 0, refreshes: 0, isWanted, hasWarned: false };
    this.pending.set(serverId, reload);
    return this.attempt(serverId, reload);
  }

  /** Runs a refresh of the connection. A pending reload waits for it: it is done if that succeeds, else it goes on. */
  async duringRefresh(serverId: number, refresh: () => Promise<void>): Promise<void> {
    const waiting = this.pending.get(serverId);
    if (waiting) {
      waiting.refreshes++;
      // What a lookup running now finds is older than what the refresh loads.
      waiting.attempt++;
      clearTimeout(waiting.timer);
    }
    let succeeded = false;
    try {
      await refresh();
      succeeded = true;
    } finally {
      // Another one after an edit during the refresh: that one goes on by itself.
      const reload = this.pending.get(serverId);
      if (reload && !succeeded) reload.isWanted = true;
      if (waiting) waiting.refreshes--;
      if (reload && reload === waiting) {
        if (succeeded) this.cancel(serverId);
        else if (reload.refreshes === 0) this.schedule(serverId, reload);
      }
    }
  }

  cancelAll(): void {
    for (const serverId of this.pending.keys()) this.cancel(serverId);
  }

  private cancel(serverId: number): void {
    clearTimeout(this.pending.get(serverId)?.timer);
    this.pending.delete(serverId);
  }

  private schedule(serverId: number, reload: Reload): void {
    reload.timer = setTimeout(() => void this.attempt(serverId, reload), RELOAD_RETRY_MS);
  }

  private isNeeded(serverId: number, reload: Reload): boolean {
    return reload.isWanted || this.context.isUsed(serverId);
  }

  private async attempt(serverId: number, reload: Reload): Promise<void> {
    if (!this.isNeeded(serverId, reload)) return this.cancel(serverId);
    const attempt = ++reload.attempt;
    const isOvertaken = () => this.pending.get(serverId) !== reload || reload.attempt !== attempt;
    let loaded: LoadedServer | null;
    try {
      loaded = await this.context.load(serverId);
    } catch (error) {
      if (isOvertaken()) return;
      if (!reload.hasWarned) {
        this.context.warn(
          `The changed settings of MQTT server ${serverId} could not be loaded, retrying every ` +
            `${RELOAD_RETRY_MS / 1000} s: ${(error as Error)?.message}`,
        );
      }
      reload.hasWarned = true;
      this.schedule(serverId, reload);
      return;
    }
    if (isOvertaken()) return;
    this.cancel(serverId);
    // The last use can have ended during the lookup.
    if (!this.isNeeded(serverId, reload)) return;
    try {
      await this.context.apply(serverId, loaded);
    } catch (error) {
      this.context.warn(
        `MQTT server ${serverId} is not connected yet after its settings changed: ${(error as Error)?.message}`,
      );
    }
  }
}
