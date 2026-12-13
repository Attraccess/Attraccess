// Gen2 and later: one WebSocket per device. `Shelly.GetStatus` gives the baseline and makes the device send what changes;
// asked again every minute, it finds a dead connection and corrects a missed update.
import type { ShellyRpcSocket, RpcSocketHandlers } from '../communication/rpc-socket';
import type { ShellySessionService } from '../communication/session.service';
import { notifiedEvents } from '../state/button-events';
import { mergeStatus } from '../state/merge-status';
import { DeviceWatcher, type WatcherContext } from './device-watcher';

export const HEARTBEAT_MS = 60_000;
export const RETRY_MIN_MS = 1000;

type Fields = Record<string, unknown>;

function statusOf(reply: unknown): Fields {
  if (reply === null || typeof reply !== 'object' || Array.isArray(reply)) {
    throw new Error('The device sent no status');
  }
  return reply as Fields;
}

export interface Gen2Timing {
  heartbeatMs: number;
  retryMinMs: number;
  /** How long a request may take; the session's own limit when left out. */
  requestTimeoutMs?: number;
}

export class Gen2Watcher extends DeviceWatcher {
  private socket: ShellyRpcSocket | null = null;
  /** Null until the baseline is there: what the device sends before it is part of it. */
  private status: Fields | null = null;
  private closed: Error | null = null;

  constructor(
    context: WatcherContext,
    private readonly sessions: Pick<ShellySessionService, 'openSocket'>,
    private readonly timing: Gen2Timing = { heartbeatMs: HEARTBEAT_MS, retryMinMs: RETRY_MIN_MS },
  ) {
    super(context, timing.retryMinMs);
  }

  override stop(): void {
    super.stop();
    this.socket?.close();
  }

  private apply(status: Fields): void {
    this.status = status;
    this.report(status);
  }

  private notified(method: string, params: Fields): void {
    if (this.status === null) return;
    if (method === 'NotifyStatus') this.apply(mergeStatus(this.status, params));
    if (method === 'NotifyFullStatus') this.apply(params);
    if (method === 'NotifyEvent') for (const event of notifiedEvents(params)) this.reportEvent(event);
  }

  protected async observe(settled: () => void): Promise<void> {
    this.status = null;
    this.closed = null;
    const socket = await this.open();
    try {
      for (;;) {
        if (!this.closed) await this.sleep(this.timing.heartbeatMs);
        if (this.isStopped) return;
        if (this.closed) throw this.closed;
        this.apply(statusOf(await socket.call('Shelly.GetStatus')));
        settled();
      }
    } finally {
      this.socket = null;
      socket.close();
    }
  }

  /** A connection whose baseline was reported. */
  private open(): Promise<ShellyRpcSocket> {
    const { device, credentials } = this.context;
    return credentials.withCredentials(device, async (current) => {
      if (this.isStopped) throw new Error('no longer watched');
      let opening: ShellyRpcSocket | null = null;
      // A connection given up here already says nothing any more, and must not cut the pause before the next try short.
      const isCurrent = () => opening !== null && this.socket === opening;
      const handlers: RpcSocketHandlers = {
        onNotification: (method, params) => {
          if (isCurrent()) this.notified(method, params);
        },
        onClose: (error) => {
          if (!isCurrent()) return;
          this.closed = error;
          this.interrupt();
        },
      };
      try {
        const socket = await this.sessions.openSocket(
          device,
          current,
          handlers,
          this.timing.requestTimeoutMs,
          (created) => {
            opening = created;
            this.socket = created;
          },
        );
        this.apply(statusOf(await socket.call('Shelly.GetStatus')));
        return socket;
      } catch (error) {
        const failed = this.socket;
        this.socket = null;
        failed?.close();
        throw error;
      }
    });
  }
}
