// Test-only: the plugin's side of the storage channel, serving a sidecar from memory. Excluded from the shipped build.
import {
  STORAGE_PATH,
  WIRE_VERSION,
  type StorageOperation,
  type StorageServerMessage,
} from '@attraccess/matter-contract';
import { WebSocket } from 'ws';
import { MemoryStorageBackend } from '../storage/backend';
import { validHeaders } from './headers';

export type StorageOwnerOptions = {
  backend?: MemoryStorageBackend;
  headers?: Record<string, string>;
  /** Answers a request with a failure instead of serving it. */
  failing?: (request: StorageOperation) => boolean;
};

export class StorageOwner {
  readonly messages: StorageServerMessage[] = [];
  /** Every request served, in order. */
  readonly requests: StorageOperation[] = [];
  closed = false;
  #waiters: (() => void)[] = [];
  /** Requests are served one after another, as the plugin does. */
  #queue: Promise<unknown> = Promise.resolve();

  private constructor(
    readonly socket: WebSocket,
    readonly backend: MemoryStorageBackend,
    private readonly options: StorageOwnerOptions,
  ) {
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as StorageServerMessage;
      this.messages.push(message);
      if (message.type === 'request') this.#serve(message.id, message.request);
      this.#notify();
    });
    socket.on('close', () => {
      this.closed = true;
      this.#notify();
    });
    socket.on('error', () => undefined);
  }

  /** Connects without attaching. Rejects with the refusal's error code when the sidecar refuses the upgrade. */
  static connect(port: number, options: StorageOwnerOptions = {}): Promise<StorageOwner> {
    const socket = new WebSocket(`ws://127.0.0.1:${port}${STORAGE_PATH}`, {
      headers: options.headers ?? validHeaders(),
    });
    const owner = new StorageOwner(socket, options.backend ?? new MemoryStorageBackend(), options);
    return new Promise((resolve, reject) => {
      socket.once('open', () => resolve(owner));
      socket.once('error', reject);
      socket.once('unexpected-response', (_req, res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => reject(new Error(JSON.parse(Buffer.concat(chunks).toString('utf8')).error.code)));
      });
    });
  }

  /** Connects, attaches and waits until Matter runs on the storage. */
  static async attach(port: number, options: StorageOwnerOptions = {}): Promise<StorageOwner> {
    const owner = await StorageOwner.connect(port, options);
    owner.socket.send(JSON.stringify({ type: 'attach', wireVersion: WIRE_VERSION }));
    await owner.until(() => owner.closed || owner.messages.some((m) => m.type === 'attached' || m.type === 'error'));
    const failed = owner.messages.find((message) => message.type === 'error');
    if (failed?.type === 'error' || owner.closed) {
      throw new Error(`attach failed: ${failed?.type === 'error' ? failed.error.code : 'channel closed'}`);
    }
    return owner;
  }

  async until(predicate: () => boolean, timeoutMs = 60_000): Promise<void> {
    const deadline = Date.now() + timeoutMs;
    while (!predicate()) {
      if (Date.now() > deadline) throw new Error('storage channel: timed out');
      await new Promise<void>((resolve) => {
        this.#waiters.push(resolve);
        setTimeout(resolve, 50).unref();
      });
    }
  }

  /** The graceful end: the sidecar pauses Matter, writes what it buffers and closes the channel. */
  async detach(): Promise<void> {
    if (this.closed) return;
    this.socket.send(JSON.stringify({ type: 'detach' }));
    await this.until(() => this.closed);
  }

  /** The connection dies, as when the API process is killed. */
  async drop(): Promise<void> {
    this.socket.terminate();
    await this.until(() => this.closed);
  }

  #serve(id: number, request: StorageOperation): void {
    this.requests.push(request);
    this.#queue = this.#queue.then(async () => {
      if (this.socket.readyState !== WebSocket.OPEN) return;
      if (this.options.failing?.(request)) {
        return this.socket.send(JSON.stringify({ type: 'failure', id, message: 'nope' }));
      }
      this.socket.send(JSON.stringify({ type: 'response', id, result: await this.#result(request) }));
    });
  }

  async #result(request: StorageOperation): Promise<Record<string, unknown>> {
    const { backend } = this;
    switch (request.op) {
      case 'get':
        return { value: await backend.get(request.context, request.key) };
      case 'keys':
        return { keys: await backend.keys(request.context) };
      case 'values':
        return { values: await backend.values(request.context) };
      case 'contexts':
        return { contexts: await backend.contexts(request.context) };
      default:
        await backend.commit(request.changes);
        return {};
    }
  }

  #notify() {
    for (const waiter of this.#waiters.splice(0)) waiter();
  }
}
