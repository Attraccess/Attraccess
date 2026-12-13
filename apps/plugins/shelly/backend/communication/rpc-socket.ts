// The WebSocket RPC channel of a Gen2+ Shelly (`ws://<ip>/rpc`, ATT-1566). Attraccess connects to the device, so nothing is
// configured there. Once it got one valid request with a `src`, the device sends `NotifyStatus` on the same connection.
// A protected device answers with a digest challenge; the password goes out only as that digest, never readable.
import { randomInt } from 'node:crypto';
import { WebSocket, type RawData } from 'ws';
import { validateShellyAddress } from './address';
import { sha256, ShellyNetworkError, ShellyUnauthorizedError, type DeviceCredentials } from './http-client';

const REQUEST_TIMEOUT_MS = 8000;
/** A full status is a few kilobytes. */
const MAX_FRAME_BYTES = 1024 * 1024;
const SOURCE = 'attraccess';

export const shellyRpcUrl = (ipAddress: string): string => `ws://${validateShellyAddress(ipAddress)}/rpc`;

type Fields = Record<string, unknown>;
interface Frame {
  id?: unknown;
  method?: unknown;
  params?: unknown;
  result?: unknown;
  error?: { code?: unknown; message?: unknown };
}
interface Challenge {
  realm: string;
  nonce: string | number;
}
interface PendingCall {
  resolve(frame: Frame): void;
  reject(error: Error): void;
  timer: NodeJS.Timeout;
}

const REFUSALS: Record<number, string> = {
  [-103]: 'it does not accept this value',
  [-104]: 'it did not finish in time',
  [-105]: 'it no longer has this component',
  [-108]: 'it is too busy',
  [-109]: 'it cannot do this now, for example because a cover is not calibrated',
  [-114]: 'it is not ready',
};

/** The device answered a request with an error. Only its code is kept: the text would be of the device's choosing. */
export class ShellyRpcError extends Error {
  constructor(
    method: string,
    readonly code: number | null,
  ) {
    const why = code === null ? '' : `: ${REFUSALS[code] ?? 'it reported an error'} (error ${code})`;
    super(`The Shelly refused ${method}${why}`);
    this.name = 'ShellyRpcError';
  }
}

export interface RpcSocketHandlers {
  /** A notification, such as `NotifyStatus` with the changed fields. */
  onNotification(method: string, params: Fields): void;
  /** The connection ended, after it was open. Called once, also after `close()`. */
  onClose(error: Error): void;
}

function parseFrame(data: RawData): Frame | null {
  try {
    const frame: unknown = JSON.parse(data.toString());
    return frame !== null && typeof frame === 'object' ? (frame as Frame) : null;
  } catch {
    return null;
  }
}

/** The digest challenge inside a 401's message (a JSON text). */
function challengeOf(message: unknown): Challenge {
  let parsed: { realm?: unknown; nonce?: unknown; algorithm?: unknown } | null = null;
  try {
    parsed = JSON.parse(String(message));
  } catch {
    // Reported below.
  }
  const { realm, nonce, algorithm } = parsed ?? {};
  if (typeof realm !== 'string' || (typeof nonce !== 'number' && typeof nonce !== 'string')) {
    throw new Error('Unreadable Shelly authentication challenge');
  }
  if (algorithm !== undefined && String(algorithm).toUpperCase() !== 'SHA-256') {
    throw new Error('Shelly Digest requires SHA-256');
  }
  return { realm, nonce };
}

export class ShellyRpcSocket {
  private socket: WebSocket | null = null;
  /** Given up here: frames of it that were read already are still delivered, and mean nothing any more. */
  private ended = false;
  private nextId = 1;
  private readonly pending = new Map<number, PendingCall>();
  private challenge: Challenge | null = null;
  /** How often the current nonce was used. */
  private nonceCount = 0;

  constructor(
    private readonly url: string,
    private readonly credentials: DeviceCredentials,
    private readonly handlers: RpcSocketHandlers,
    private readonly timeoutMs = REQUEST_TIMEOUT_MS,
  ) {}

  connect(): Promise<void> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(this.url, {
        handshakeTimeout: this.timeoutMs,
        maxPayload: MAX_FRAME_BYTES,
        perMessageDeflate: false,
        followRedirects: false,
        // Frames that arrive together are handled one after the other: a reply resolves a promise, so a notification
        // sent after it would otherwise be applied first and then be overwritten by the older reply.
        allowSynchronousEvents: false,
      });
      this.socket = socket;
      let opened = false;
      let cause: unknown;
      socket.on('open', () => {
        opened = true;
        resolve();
      });
      socket.on('message', (data) => {
        try {
          this.receive(data);
        } catch (error) {
          // Thrown out of an event listener it would end the whole process: it costs this connection only.
          cause = error;
          this.close();
        }
      });
      // `close` always follows and ends the connection.
      socket.on('error', (error) => (cause = error));
      socket.on('close', () => {
        const detail = cause instanceof Error ? ` (${cause.message})` : '';
        const error = new ShellyNetworkError(`Shelly connection ${this.url} closed${detail}`, { cause, sent: opened });
        this.failPending(error);
        if (opened) this.handlers.onClose(error);
        else reject(error);
      });
    });
  }

  /** Ends the connection at once, without waiting for the device. */
  close(): void {
    this.ended = true;
    this.socket?.terminate();
  }

  /**
   * One request. A protected device refuses the first one with a nonce, and a nonce that became too old with a new one;
   * refusing the answer to a nonce it just gave means the password is wrong.
   */
  async call(method: string, params?: Fields): Promise<unknown> {
    let answersNewChallenge = false;
    for (;;) {
      const auth = this.challenge && this.authFor(this.challenge);
      const frame = await this.exchange(method, params, auth);
      if (!frame.error) return frame.result;
      if (frame.error.code !== 401) {
        throw new ShellyRpcError(method, typeof frame.error.code === 'number' ? frame.error.code : null);
      }
      if (!this.credentials.currentPassword) throw new ShellyUnauthorizedError(this.url, false);
      if (answersNewChallenge) throw new ShellyUnauthorizedError(this.url, true);
      this.challenge = challengeOf(frame.error.message);
      this.nonceCount = 0;
      answersNewChallenge = true;
    }
  }

  private authFor({ realm, nonce }: Challenge): Fields {
    const username = this.credentials.username?.trim() || 'admin';
    const nc = ++this.nonceCount;
    const cnonce = randomInt(1, 2 ** 31);
    const ha1 = sha256(`${username}:${realm}:${this.credentials.currentPassword ?? ''}`);
    const ha2 = sha256('dummy_method:dummy_uri');
    const response = sha256(`${ha1}:${nonce}:${nc}:${cnonce}:auth:${ha2}`);
    return { realm, username, nonce, cnonce, nc, response, algorithm: 'SHA-256' };
  }

  private exchange(method: string, params: Fields | undefined, auth: Fields | null): Promise<Frame> {
    return new Promise((resolve, reject) => {
      const { socket } = this;
      if (socket?.readyState !== WebSocket.OPEN) {
        reject(new ShellyNetworkError(`Shelly connection ${this.url} is closed`, { sent: false }));
        return;
      }
      const id = this.nextId++;
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new ShellyNetworkError(`Shelly request ${this.url} ${method} failed: the device did not answer in time`, {
            timedOut: true,
          }),
        );
      }, this.timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      socket.send(JSON.stringify({ id, src: SOURCE, method, params, ...(auth ? { auth } : {}) }));
    });
  }

  private receive(data: RawData): void {
    if (this.ended) return;
    const frame = parseFrame(data);
    if (!frame) return;
    if (typeof frame.method === 'string') {
      const { params } = frame;
      if (params !== null && typeof params === 'object') this.handlers.onNotification(frame.method, params as Fields);
      return;
    }
    const call = this.pending.get(frame.id as number);
    if (!call) return;
    this.pending.delete(frame.id as number);
    clearTimeout(call.timer);
    call.resolve(frame);
  }

  private failPending(error: Error): void {
    for (const call of this.pending.values()) {
      clearTimeout(call.timer);
      call.reject(error);
    }
    this.pending.clear();
  }
}
