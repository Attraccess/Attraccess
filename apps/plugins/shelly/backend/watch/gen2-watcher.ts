// Gen2 and later: one WebSocket per device. `Shelly.GetStatus` gives the baseline and makes the device send what changes;
// asked again every minute, it finds a dead connection and corrects a missed update.
import { ShellyRpcSocket, type RpcSocketHandlers } from '../communication/rpc-socket';
import { mergeStatus } from '../state/merge-status';
import { DeviceWatcher, type WatcherContext } from './device-watcher';

export const HEARTBEAT_MS = 60_000;
const RETRY_MIN_MS = 1000;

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
  /** How long a request may take; the socket's own limit when left out. */
  requestTimeoutMs?: number;
}

export class Gen2Watcher extends DeviceWatcher {
  private socket: ShellyRpcSocket | null = null;

  constructor(
    context: WatcherContext,
    private readonly url: string,
    private readonly timing: Gen2Timing = { heartbeatMs: HEARTBEAT_MS, retryMinMs: RETRY_MIN_MS },
  ) {
    super(context, timing.retryMinMs);
  }

  override stop(): void {
    super.stop();
    this.socket?.close();
  }

  protected async observe(settled: () => void): Promise<void> {
    /** Null until the baseline is there: what the device sends before it is part of it. */
    let status: Fields | null = null;
    let closed = null as Error | null;
    const apply = (next: Fields) => {
      status = next;
      this.report(next, 'subscription');
    };
    const socket = await this.context.credentials.withCredentials(this.context.device, async (credentials) => {
      if (this.isStopped) throw new Error('no longer watched');
      const handlers: RpcSocketHandlers = {
        onNotification: (method, params) => {
          if (status === null) return;
          if (method === 'NotifyStatus') apply(mergeStatus(status, params));
          if (method === 'NotifyFullStatus') apply(params);
        },
        onClose: (error) => {
          closed = error;
          // Given up here already: waking the watcher would cut its pause before the next try short.
          if (this.socket === opening) this.interrupt();
        },
      };
      const opening = new ShellyRpcSocket(this.url, credentials, handlers, this.timing.requestTimeoutMs);
      this.socket = opening;
      try {
        await opening.connect();
        apply(statusOf(await opening.call('Shelly.GetStatus')));
        return opening;
      } catch (error) {
        this.socket = null;
        opening.close();
        throw error;
      }
    });
    try {
      for (;;) {
        if (!closed) await this.sleep(this.timing.heartbeatMs);
        if (this.isStopped) return;
        if (closed) throw closed;
        apply(statusOf(await socket.call('Shelly.GetStatus')));
        settled();
      }
    } finally {
      this.socket = null;
      socket.close();
    }
  }
}
