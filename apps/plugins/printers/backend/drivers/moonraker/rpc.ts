// JSON-RPC over Moonraker's websocket. Messages that are not JSON are ignored, too large ones close the socket.
import WebSocket from 'ws';
import { PrinterError } from '../contract';
import { asObject } from '../shared/values';

export const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;

interface Pending {
  resolve: (value: unknown) => void;
  reject: (error: PrinterError) => void;
  timer: NodeJS.Timeout;
}

export interface RpcHandlers {
  notify: (method: string, params: unknown[]) => void;
  /** Every message, for the silence watch. */
  heard: () => void;
}

export class RpcSocket {
  private readonly socket: WebSocket;
  private readonly pending = new Map<number, Pending>();
  private nextId = 1;
  /** Resolves when the socket is open; rejects with the reason it did not open. */
  readonly opened: Promise<void>;
  readonly closed: Promise<void>;

  constructor(
    url: string,
    private readonly timeoutMs: number,
    private readonly handlers: RpcHandlers,
  ) {
    this.socket = new WebSocket(url, {
      maxPayload: MAX_MESSAGE_BYTES,
      handshakeTimeout: timeoutMs,
      followRedirects: false,
    });
    this.opened = new Promise((resolve, reject) => {
      this.socket.once('open', () => resolve());
      this.socket.once('unexpected-response', (_request, response) => {
        const status = response.statusCode ?? 0;
        reject(new PrinterError(status === 401 || status === 403 ? 'auth_failed' : 'rejected'));
        this.socket.terminate();
      });
      this.socket.once('error', () => reject(new PrinterError('unreachable')));
      this.socket.once('close', () => reject(new PrinterError('unreachable')));
    });
    // Errors are followed by `close`, which is what ends the session.
    this.socket.on('error', () => undefined);
    this.socket.on('message', (data) => this.receive(data as Buffer));
    this.closed = new Promise((resolve) => {
      this.socket.once('close', () => {
        for (const pending of this.pending.values()) {
          clearTimeout(pending.timer);
          pending.reject(new PrinterError('unreachable'));
        }
        this.pending.clear();
        resolve();
      });
    });
  }

  private receive(data: Buffer): void {
    let message: Record<string, unknown> | null;
    try {
      message = asObject(JSON.parse(data.toString('utf8')));
    } catch {
      return;
    }
    if (!message) return;
    this.handlers.heard();
    if (typeof message.method === 'string') {
      this.handlers.notify(message.method, Array.isArray(message.params) ? message.params : []);
      return;
    }
    const pending = typeof message.id === 'number' ? this.pending.get(message.id) : undefined;
    if (!pending) return;
    this.pending.delete(message.id as number);
    clearTimeout(pending.timer);
    if (message.error !== undefined) pending.reject(new PrinterError('rejected'));
    else pending.resolve(message.result);
  }

  call(method: string, params?: Record<string, unknown>): Promise<unknown> {
    if (this.socket.readyState !== WebSocket.OPEN) return Promise.reject(new PrinterError('unreachable'));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new PrinterError('timeout'));
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.socket.send(JSON.stringify({ jsonrpc: '2.0', method, params, id }));
    });
  }

  terminate(): void {
    this.socket.terminate();
  }
}
