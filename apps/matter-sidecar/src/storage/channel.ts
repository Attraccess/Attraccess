// The sidecar's end of the storage channel: the plugin that attaches answers the sidecar's storage requests over this
// WebSocket. One attachment at a time. Whenever the channel ends or a request fails, Matter pauses.
import {
  buildError,
  CLOSE_CODES,
  MAX_STORAGE_CONTEXT_LENGTH,
  MAX_STORAGE_MESSAGE_BYTES,
  storageClientMessageSchema,
  storageResultSchemas,
  STORAGE_REQUEST_TIMEOUT_MS,
  type ErrorCode,
  type StorageChange,
  type StorageClientMessage,
  type StorageOperation,
  type StorageResult,
  type StorageServerMessage,
} from '@attraccess/matter-contract';
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';
import { WebSocket, WebSocketServer } from 'ws';
import { versionedRefusal, type RunningReleases } from '../admission';
import { ApiError } from '../api-error';
import { UNAUTHORIZED_MESSAGE, type TokenAuthenticator } from '../auth';
import type { SidecarConfig } from '../config';
import { storageUnavailable } from '../fabric/manager';
import { checkLocalAccess, correlationIdFrom, rejectUpgrade, type ErrorReply } from '../http-utils';
import type { Logger } from '../logger';
import type { MatterPlatform } from '../matter-platform';
import type { MatterStorageBackend } from './backend';

const HEARTBEAT_MS = 5_000;
/** How long a connection may stay open without sending `attach`. */
const ATTACH_TIMEOUT_MS = 10_000;
/** How long a channel that failed a request may take to close before it is cut. */
const CLOSE_GRACE_MS = 2_000;

type Pending = {
  op: StorageOperation['op'];
  resolve: (result: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

/** The storage as the attached plugin serves it, over one channel. */
export class ChannelStorageBackend implements MatterStorageBackend {
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #lost = false;

  constructor(
    private readonly send: (message: StorageServerMessage) => void,
    /** Ends the channel after a request that failed or timed out: what matter.js holds may no longer match. */
    private readonly drop: () => void,
    private readonly timeoutMs = STORAGE_REQUEST_TIMEOUT_MS,
  ) {}

  async get(context: string[], key: string) {
    return (await this.#request({ op: 'get', context, key })).value;
  }

  async keys(context: string[]) {
    return (await this.#request({ op: 'keys', context })).keys;
  }

  async values(context: string[]) {
    return (await this.#request({ op: 'values', context })).values;
  }

  async contexts(context: string[]) {
    return (await this.#request({ op: 'contexts', context })).contexts;
  }

  async commit(changes: StorageChange[]) {
    await this.#request({ op: 'commit', changes });
  }

  /** Applies the plugin's answer. */
  settle(message: Extract<StorageClientMessage, { type: 'response' | 'failure' }>): void {
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    clearTimeout(pending.timer);
    const parsed = message.type === 'response' ? storageResultSchemas[pending.op].safeParse(message.result) : null;
    if (parsed?.success) return pending.resolve(parsed.data);
    pending.reject(storageUnavailable());
    this.#fail();
  }

  /**
   * A request failed or timed out: what matter.js holds may no longer match the storage. Every waiting and later request
   * fails at once, before the channel closes, so no write sent after the failure can land without the failed one.
   */
  #fail(): void {
    if (this.#lost) return;
    this.lose();
    this.drop();
  }

  /** The channel ended: every waiting and later request fails. */
  lose(): void {
    this.#lost = true;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(storageUnavailable());
    }
    this.#pending.clear();
  }

  #request<Op extends StorageOperation['op']>(
    request: Extract<StorageOperation, { op: Op }>,
  ): Promise<StorageResult<Op>> {
    if (this.#lost) return Promise.reject(storageUnavailable());
    // The plugin would refuse it and end the channel; refusing it here fails only this request and changes nothing.
    if (contextsOf(request).some((context) => context.join('.').length > MAX_STORAGE_CONTEXT_LENGTH)) {
      return Promise.reject(new ApiError('internal_error', 'A Matter storage context is too long to be stored.'));
    }
    const id = this.#nextId++;
    return new Promise<StorageResult<Op>>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(storageUnavailable());
        this.#fail();
      }, this.timeoutMs);
      timer.unref();
      this.#pending.set(id, { op: request.op, resolve: resolve as (result: unknown) => void, reject, timer });
      this.send({ type: 'request', id, request });
    });
  }
}

export type StorageChannelOptions = {
  config: SidecarConfig;
  running: RunningReleases;
  logger: Logger;
  auth: TokenAuthenticator;
  isDraining: () => boolean;
  platform: () => MatterPlatform | null;
  heartbeatMs?: number;
};

type Owner = { socket: WebSocket; backend: ChannelStorageBackend };

/** Serves `STORAGE_PATH`: at most one plugin owns the storage at a time. */
export class StorageChannel {
  private readonly server = new WebSocketServer({ noServer: true, maxPayload: MAX_STORAGE_MESSAGE_BYTES });
  private owner: Owner | null = null;

  constructor(private readonly options: StorageChannelOptions) {}

  handleUpgrade(req: IncomingMessage, socket: Duplex, head: Buffer, remoteAddress?: string): void {
    socket.on('error', () => socket.destroy());
    const correlationId = correlationIdFrom(req.headers);
    const refusal = this.refusal(req, remoteAddress);
    if (refusal) return rejectUpgrade(socket, refusal, correlationId);
    this.server.handleUpgrade(req, socket, head, (ws) => this.accept(ws, correlationId));
  }

  /** Same order as every other request, then the transport rule and the single owner. */
  private refusal(req: IncomingMessage, remoteAddress?: string): ErrorReply | null {
    const { config, auth, running, isDraining } = this.options;
    const denied = checkLocalAccess(req.headers, config.allowedHosts);
    if (denied) return { code: 'forbidden_origin', message: denied };
    if (auth.check(req.headers, remoteAddress)) return { code: 'unauthorized', message: UNAUTHORIZED_MESSAGE };
    const refused = versionedRefusal(req.headers, running, isDraining);
    if (refused) return refused;
    // Storage values are fabric secrets. `MATTER_SIDECAR_ALLOW_INSECURE_REMOTE` does not open this.
    if (config.insecureRemote) {
      return {
        code: 'insecure_transport',
        message:
          'Matter storage carries fabric secrets and is refused over plain HTTP on a non-loopback address. ' +
          'Serve the sidecar with TLS (MATTER_SIDECAR_TLS_CERT_FILE and MATTER_SIDECAR_TLS_KEY_FILE).',
      };
    }
    if (!this.options.platform()?.attach) {
      return { code: 'unsupported_capability', message: 'This sidecar takes no storage.' };
    }
    if (this.owner) {
      return {
        code: 'storage_owned',
        message: 'Another Attraccess instance holds the Matter storage. It is free once that instance disconnects.',
      };
    }
    return null;
  }

  private accept(socket: WebSocket, correlationId: string): void {
    const send = (message: StorageServerMessage) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
    };
    const backend = new ChannelStorageBackend(send, () => {
      // Says why before the channel ends: a storage that cannot be read would otherwise look like a dropped link, and
      // the plugin could only show "detached" instead of "failed".
      send({
        type: 'error',
        ...buildError('storage_unavailable', 'The storage failed a request, so Matter paused.', correlationId),
      });
      socket.close(CLOSE_CODES.policyViolation, 'storage_failed');
      // A peer that does not answer the close must not hold the storage.
      setTimeout(() => socket.terminate(), CLOSE_GRACE_MS).unref();
    });
    const owner: Owner = { socket, backend };
    // A second upgrade in the same tick was already refused: the owner is taken here, synchronously.
    this.owner = owner;
    let attached = false;
    let alive = true;
    socket.on('pong', () => (alive = true));
    // A peer that vanished without closing would otherwise keep the storage forever.
    const heartbeat = setInterval(() => {
      if (!alive) return socket.terminate();
      alive = false;
      socket.ping();
    }, this.options.heartbeatMs ?? HEARTBEAT_MS);
    heartbeat.unref();
    const attachTimer = setTimeout(
      () => socket.close(CLOSE_CODES.policyViolation, 'no attach message'),
      ATTACH_TIMEOUT_MS,
    );
    attachTimer.unref();
    const fail = (code: ErrorCode, message: string) => {
      send({ type: 'error', ...buildError(code, message, correlationId) });
      socket.close(CLOSE_CODES.policyViolation, code);
    };
    socket.on('error', () => undefined);
    socket.on('message', (data) => {
      const message = parse(data);
      if (!message) return fail('validation_failed', 'Message does not match the wire contract.');
      if (message.type === 'response' || message.type === 'failure') return backend.settle(message);
      if (message.type === 'detach') return void this.release(owner, () => send({ type: 'detached' }));
      if (attached) return fail('validation_failed', 'The storage is already attached on this connection.');
      attached = true;
      clearTimeout(attachTimer);
      void this.attach(backend, send, fail);
    });
    socket.on('close', () => {
      clearInterval(heartbeat);
      clearTimeout(attachTimer);
      backend.lose();
      // Queued before the ownership is given up, so a new owner's attach always runs after this detach.
      void this.options.platform()?.detach?.(backend);
      if (this.owner === owner) this.owner = null;
    });
  }

  private async attach(
    backend: ChannelStorageBackend,
    send: (message: StorageServerMessage) => void,
    fail: (code: ErrorCode, message: string) => void,
  ): Promise<void> {
    try {
      const fabric = await this.options.platform()?.attach?.(backend);
      if (fabric) send({ type: 'attached', fabric });
    } catch (error) {
      this.options.logger('warn', 'the matter storage could not be attached', {
        error: error instanceof Error ? error.name : 'unknown',
      });
      if (error instanceof ApiError) fail(error.code, error.message);
      else fail('internal_error', 'The Matter storage could not be attached.');
    }
  }

  /** Pauses Matter while the channel is still open, so what matter.js buffers is written, then closes it. */
  private async release(owner: Owner, announce: () => void): Promise<void> {
    await this.options.platform()?.detach?.(owner.backend);
    announce();
    owner.socket.close(CLOSE_CODES.normal, 'detached');
  }

  /** Sidecar shutdown: Matter stops while the storage still takes its last writes. */
  async shutdown(): Promise<void> {
    const owner = this.owner;
    if (!owner) return;
    await this.release(owner, () => {
      if (owner.socket.readyState === WebSocket.OPEN) owner.socket.send(JSON.stringify({ type: 'detached' }));
    });
  }

  terminate(): void {
    this.owner?.socket.terminate();
  }
}

const contextsOf = (request: StorageOperation): string[][] =>
  request.op === 'commit' ? request.changes.map((change) => change.context) : [request.context];

function parse(data: unknown): StorageClientMessage | null {
  try {
    const parsed = storageClientMessageSchema.safeParse(JSON.parse(String(data)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}
