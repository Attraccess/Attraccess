import {
  BLE_REQUEST_TIMEOUT_MS,
  decodeGattValue,
  encodeGattValue,
  type CarrierReason,
  type GattRequest,
} from '@attraccess/matter-contract';
import { Subject, type Observable } from 'rxjs';
import { CarrierFailure, type GattCarrier } from './carrier';

/** Downstream messages of a browser relay: one GATT request at a time on the live topic. */
export type RelayDownstream =
  { type: 'hello' } | { type: 'request'; id: number; request: GattRequest } | { type: 'release' };

type Pending = {
  resolve: (answer: { mtu?: number; value?: Uint8Array }) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

/**
 * How long the browser has to answer one GATT request (a connect takes longest). Strictly below the sidecar's own
 * request timeout, so a silent tab ends here first and the sidecar reports `browser_gone`, not `carrier_error`.
 */
export const RELAY_REQUEST_TIMEOUT_MS = BLE_REQUEST_TIMEOUT_MS - 5_000;
/**
 * The browser sends a heartbeat every 5 s. The relay checks this often and ends itself once no heartbeat came for the
 * grace period: a closed tab, a refresh or a logout ends the session 10 to 12.5 s after its last heartbeat.
 */
export const RELAY_HEARTBEAT_CHECK_MS = 2_500;
export const RELAY_HEARTBEAT_GRACE_MS = 10_000;
/** The ATT MTU when the browser does not report one: Web Bluetooth hides it, and BLE 4.2+ devices negotiate 247. */
const DEFAULT_ATT_MTU = 247;
/** No relay outlives a commissioning attempt, whatever the browser does. */
export const RELAY_MAX_AGE_MS = 12 * 60_000;

/**
 * The sidecar's carrier on the browser path: the administrator's tab moves the GATT bytes. The relay is bound to one
 * signed-in user, one commissioning session and an unguessable id. Missing heartbeats (a closed tab, a refresh or a
 * logout) end it within the grace period, so the relay never keeps a session alive on its own.
 */
export class BrowserRelay implements GattCarrier {
  readonly id: string;
  readonly sessionId: string;
  readonly userId: number;
  readonly downstream = new Subject<RelayDownstream>();

  readonly #pending = new Map<number, Pending>();
  readonly #lost = new Set<(reason: CarrierReason) => void>();
  #indication: ((segment: Uint8Array) => void) | undefined;
  #lostReason: CarrierReason | undefined;
  #nextId = 1;
  #lastHeartbeat = Date.now();
  #ready = false;
  #readyResolve: (() => void) | undefined;
  #readyReject: ((error: CarrierFailure) => void) | undefined;
  /** Settles on `ready`, or rejects with the cause when the relay ends first (the tab never subscribed). */
  readonly #readyPromise: Promise<void>;
  readonly #heartbeat: NodeJS.Timeout;
  readonly #expiry: NodeJS.Timeout;

  constructor(options: { id: string; sessionId: string; userId: number }) {
    this.id = options.id;
    this.sessionId = options.sessionId;
    this.userId = options.userId;
    this.#readyPromise = new Promise((resolve, reject) => {
      this.#readyResolve = resolve;
      this.#readyReject = reject;
    });
    // Nobody may be waiting when the relay ends unready; the rejection is read through waitReady only.
    this.#readyPromise.catch(() => undefined);
    this.#heartbeat = setInterval(() => this.checkHeartbeat(), RELAY_HEARTBEAT_CHECK_MS);
    this.#heartbeat.unref();
    this.#expiry = setTimeout(() => this.end('browser_gone'), RELAY_MAX_AGE_MS);
    this.#expiry.unref();
  }

  /** The browser's first message after it subscribed to the relay topic: it can answer now. */
  markReady(): void {
    if (this.#ready) return;
    this.#ready = true;
    this.#readyResolve?.();
  }

  get ready(): boolean {
    return this.#ready;
  }

  /** The browser announced its subscription; nothing is requested before it. */
  waitReady(signal: AbortSignal): Promise<void> {
    if (this.#ready) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const onAbort = () => reject(new CarrierFailure('browser_gone'));
      signal.addEventListener('abort', onAbort, { once: true });
      this.#readyPromise.then(
        () => {
          signal.removeEventListener('abort', onAbort);
          resolve();
        },
        (error: unknown) => {
          signal.removeEventListener('abort', onAbort);
          reject(error);
        },
      );
    });
  }

  touch(): void {
    this.#lastHeartbeat = Date.now();
  }

  async connect(signal?: AbortSignal): Promise<{ mtu: number }> {
    // Only wait when not ready yet: requests must reach the browser in call order.
    if (!this.#ready) await this.waitReady(signal ?? new AbortController().signal);
    const answer = await this.request({ op: 'connect' });
    return { mtu: answer.mtu ?? DEFAULT_ATT_MTU };
  }

  async write(segment: Uint8Array): Promise<void> {
    await this.request({ op: 'write', value: encodeGattValue(segment) });
  }

  async read(): Promise<Uint8Array> {
    const answer = await this.request({ op: 'read' });
    return answer.value ?? new Uint8Array();
  }

  async disconnect(): Promise<void> {
    if (this.#lostReason) return;
    await this.request({ op: 'disconnect' }).catch(() => undefined);
    // A requested disconnect is no loss: the carrier ends without telling its lost listeners.
    this.finish('disconnected', false);
  }

  onIndication(listener: (segment: Uint8Array) => void): void {
    this.#indication = listener;
  }

  onLost(listener: (reason: CarrierReason) => void): void {
    this.#lost.add(listener);
  }

  /** An answer from the browser's POST. A failure or a lost link ends the relay. */
  answer(answer: {
    type: 'result' | 'failed' | 'indication' | 'lost';
    id?: number;
    mtu?: number;
    value?: string;
    reason?: CarrierReason;
  }): void {
    if (this.#lostReason) return;
    if (answer.type === 'indication') {
      if (answer.value !== undefined) this.#indication?.(decodeGattValue(answer.value));
      return;
    }
    if (answer.type === 'lost') return this.end(answer.reason ?? 'browser_gone');
    const pending = answer.id === undefined ? undefined : this.#pending.get(answer.id);
    if (!pending) return;
    this.#pending.delete(answer.id as number);
    clearTimeout(pending.timer);
    if (answer.type === 'failed') {
      const reason = answer.reason ?? 'browser_failed';
      pending.reject(new CarrierFailure(reason));
      this.end(reason);
      return;
    }
    pending.resolve({
      ...(answer.mtu === undefined ? {} : { mtu: answer.mtu }),
      ...(answer.value === undefined ? {} : { value: decodeGattValue(answer.value) }),
    });
  }

  /** The relay lost its browser on its own: it ends once and reports the cause to its lost listeners. */
  end(reason: CarrierReason): void {
    this.finish(reason, true);
  }

  /** The session that owns the relay ends it: the browser is told to release, nobody hears of a loss. */
  release(): void {
    this.finish('browser_gone', false);
  }

  /** Ends the relay once: pending requests reject, the browser is told to release, the cause is kept. */
  private finish(reason: CarrierReason, notify: boolean): void {
    if (this.#lostReason) return;
    this.#lostReason = reason;
    clearInterval(this.#heartbeat);
    clearTimeout(this.#expiry);
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new CarrierFailure(reason));
    }
    this.#pending.clear();
    if (!this.#ready) this.#readyReject?.(new CarrierFailure(reason));
    this.downstream.next({ type: 'release' });
    this.downstream.complete();
    if (notify) for (const listener of this.#lost) listener(reason);
  }

  get lostReason(): CarrierReason | undefined {
    return this.#lostReason;
  }

  get topic(): Observable<RelayDownstream> {
    return this.downstream.asObservable();
  }

  private checkHeartbeat(): void {
    if (Date.now() - this.#lastHeartbeat > RELAY_HEARTBEAT_GRACE_MS) this.end('browser_gone');
  }

  private request(request: GattRequest): Promise<{ mtu?: number; value?: Uint8Array }> {
    if (this.#lostReason) return Promise.reject(new CarrierFailure(this.#lostReason));
    const id = this.#nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        const error = new CarrierFailure('browser_gone');
        reject(error);
        this.end('browser_gone');
      }, RELAY_REQUEST_TIMEOUT_MS);
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer });
      this.downstream.next({ type: 'request', id, request });
    });
  }
}
