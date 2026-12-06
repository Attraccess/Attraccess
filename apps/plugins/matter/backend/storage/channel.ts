// One attempt to attach the plugin's storage to the sidecar: connects the storage channel, sends `attach` and answers
// the sidecar's requests until the channel ends.
import {
  CLOSE_CODES,
  MAX_STORAGE_MESSAGE_BYTES,
  STORAGE_PATH,
  storageServerMessageSchema,
  WIRE_VERSION,
  type StorageClientMessage,
  type StorageOperation,
  type StorageServerMessage,
} from '@attraccess/matter-contract';
import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';
import type { ChannelTarget } from '../client/connection';
import { classifyHttpFailure } from '../client/errors';
import { eventsUrl, parseEndpoint } from '../client/url';

const HANDSHAKE_TIMEOUT_MS = 10_000;
/** The sidecar pings every few seconds; this long without anything means the link is dead. */
const SILENCE_MS = 30_000;

export type ChannelHandlers = {
  /** Serves one storage request. A rejection tells the sidecar nothing was changed. */
  serve(request: StorageOperation): Promise<Record<string, unknown>>;
  attached(): void;
  /** The channel ended; `code` is the contract error code when the sidecar or the handshake named one. */
  closed(code: string | null): void;
  warn(message: string): void;
};

export class StorageChannel {
  private socket: WebSocket | null = null;
  private watchdog: NodeJS.Timeout | undefined;
  /** Requests are served in the order they arrive, so a read never overtakes a write. */
  private queue: Promise<unknown> = Promise.resolve();
  private error: string | null = null;
  private ended = false;
  /** A request failed: every later one is refused without being served. */
  private failed = false;
  private onDetached: (() => void) | undefined;

  constructor(private readonly handlers: ChannelHandlers) {}

  open(target: ChannelTarget): void {
    const correlationId = randomUUID();
    const socket = new WebSocket(eventsUrl(parseEndpoint(target.url), STORAGE_PATH), {
      headers: target.headers(correlationId),
      ...target.tls,
      handshakeTimeout: HANDSHAKE_TIMEOUT_MS,
      maxPayload: MAX_STORAGE_MESSAGE_BYTES,
      followRedirects: false,
    });
    this.socket = socket;
    socket.on('open', () => {
      this.watch();
      this.send({ type: 'attach', wireVersion: WIRE_VERSION });
    });
    socket.on('ping', () => this.watch());
    socket.on('message', (data) => {
      this.watch();
      this.onMessage(data);
    });
    socket.on('unexpected-response', (_request, response) => {
      const chunks: Buffer[] = [];
      response.on('data', (chunk: Buffer) => chunks.length < 64 && chunks.push(chunk));
      response.on('end', () => {
        const body = Buffer.concat(chunks).toString('utf8');
        this.error = classifyHttpFailure(response.statusCode ?? 0, body, null).code;
        socket.terminate();
        this.end();
      });
    });
    socket.on('error', () => this.end());
    socket.on('close', () => this.end());
  }

  /** Asks the sidecar to pause Matter and write what it buffers, then closes. Resolves when it did, or the link ends. */
  detach(): Promise<void> {
    if (this.ended || this.socket?.readyState !== WebSocket.OPEN) {
      this.close();
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      this.onDetached = resolve;
      this.send({ type: 'detach' });
    });
  }

  /** Drops the channel without waiting; the sidecar pauses Matter. */
  close(): void {
    const socket = this.socket;
    if (socket) {
      if (socket.readyState === WebSocket.CONNECTING) socket.terminate();
      else socket.close(CLOSE_CODES.normal, 'client closing');
    }
    this.end();
  }

  private end(): void {
    if (this.ended) return;
    this.ended = true;
    clearTimeout(this.watchdog);
    this.onDetached?.();
    this.handlers.closed(this.error);
  }

  private watch(): void {
    clearTimeout(this.watchdog);
    this.watchdog = setTimeout(() => this.socket?.terminate(), SILENCE_MS);
    this.watchdog.unref();
  }

  private send(message: StorageClientMessage): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(message));
  }

  private onMessage(data: unknown): void {
    const message = parse(data);
    if (!message) {
      this.error = 'internal_error';
      return this.close();
    }
    switch (message.type) {
      case 'request':
        // A failing answer must not stop the chain: every later request would go unanswered.
        this.queue = this.queue.then(() => this.answer(message)).catch(() => undefined);
        return;
      case 'attached':
        return this.handlers.attached();
      case 'detached':
        return this.onDetached?.();
      case 'error':
        this.error = message.error.code;
        this.handlers.warn(`the Matter sidecar refused the storage: ${message.error.code}`);
        return this.close();
    }
  }

  /**
   * Settles once every request received so far was served or refused; a request still running in the database (a slow
   * commit) keeps it waiting after the channel ended.
   */
  drained(): Promise<void> {
    return this.queue.then(
      () => undefined,
      () => undefined,
    );
  }

  private async answer({ id, request }: Extract<StorageServerMessage, { type: 'request' }>): Promise<void> {
    if (this.ended) return;
    // After a failure the sidecar's state no longer matches the storage: a later commit must not land without the
    // failed one before it.
    if (this.failed) return this.send({ type: 'failure', id, message: 'An earlier storage request failed.' });
    try {
      this.send({ type: 'response', id, result: await this.handlers.serve(request) });
    } catch (error) {
      // The class name only: a database error could quote a value.
      this.handlers.warn(`a Matter storage ${request.op} failed (${error instanceof Error ? error.name : 'unknown'})`);
      this.send({ type: 'failure', id, message: 'The storage request failed.' });
      this.failed = true;
      this.error ??= 'storage_unavailable';
      // Behind the requests already queued, so each of them is refused before the channel closes.
      this.queue = this.queue.then(() => this.close()).catch(() => undefined);
    }
  }
}

function parse(data: unknown): StorageServerMessage | null {
  try {
    const parsed = storageServerMessageSchema.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
