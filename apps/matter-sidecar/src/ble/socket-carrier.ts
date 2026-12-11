import {
  BLE_REQUEST_TIMEOUT_MS,
  decodeGattValue,
  encodeGattValue,
  type BleClientMessage,
  type BleServerMessage,
  type CarrierReason,
  type GattRequest,
} from '@attraccess/matter-contract';
import { GattCarrierError, type GattCarrier } from './gatt-carrier';

type Answer = Extract<BleClientMessage, { type: 'connected' | 'done' }>;
type Pending = { resolve: (answer: Answer) => void; reject: (error: Error) => void; timer: NodeJS.Timeout };

/** How long a disconnect may take before the carrier is given up anyway. */
const DISCONNECT_TIMEOUT_MS = 5_000;

/**
 * The sidecar's end of a remote carrier: GATT requests go to the plugin over the BLE channel, answers and indications
 * come back. The first failure or loss ends the carrier: every pending and later request rejects with its reason.
 * A loss after the sidecar's own `disconnect()` (matter.js closed the channel) is the disconnect it asked for: it ends
 * the carrier the same way but is not reported as lost.
 */
export class SocketGattCarrier implements GattCarrier {
  readonly #pending = new Map<number, Pending>();
  #nextId = 1;
  #lost: CarrierReason | undefined;
  #connected = false;
  /** `disconnect()` was called and no `connect()` since: a loss now is the requested disconnect. */
  #closing = false;
  #indication: ((segment: Uint8Array) => void) | undefined;
  readonly #onLost = new Set<(reason: CarrierReason) => void>();

  constructor(
    private readonly send: (message: BleServerMessage) => void,
    private readonly timeoutMs = BLE_REQUEST_TIMEOUT_MS,
  ) {}

  /** Why the carrier lost the link on its own; undefined while it is up or after it was disconnected on purpose. */
  get lostReason(): CarrierReason | undefined {
    return this.#closing ? undefined : this.#lost;
  }

  async connect(signal?: AbortSignal): Promise<{ mtu: number }> {
    if (!this.#lost) this.#closing = false;
    const onAbort = () => this.lose('carrier_error');
    signal?.addEventListener('abort', onAbort, { once: true });
    try {
      const answer = await this.#request({ op: 'connect' });
      if (answer.type !== 'connected') throw new GattCarrierError('carrier_error');
      this.#connected = true;
      return { mtu: answer.mtu };
    } finally {
      signal?.removeEventListener('abort', onAbort);
    }
  }

  async write(segment: Uint8Array): Promise<void> {
    await this.#request({ op: 'write', value: encodeGattValue(segment) });
  }

  async read(): Promise<Uint8Array> {
    const answer = await this.#request({ op: 'read' });
    return answer.type === 'done' && answer.value ? decodeGattValue(answer.value) : new Uint8Array();
  }

  async disconnect(): Promise<void> {
    if (!this.#connected || this.#lost) return;
    this.#connected = false;
    this.#closing = true;
    await this.#request({ op: 'disconnect' }, DISCONNECT_TIMEOUT_MS).catch(() => undefined);
  }

  onIndication(listener: (segment: Uint8Array) => void): void {
    this.#indication = listener;
  }

  onLost(listener: (reason: CarrierReason) => void): void {
    this.#onLost.add(listener);
  }

  /** Applies a message from the plugin. */
  handle(message: Exclude<BleClientMessage, { type: 'attach' }>): void {
    if (message.type === 'indication') {
      if (!this.#lost) this.#indication?.(decodeGattValue(message.value));
      return;
    }
    if (message.type === 'lost') return this.lose(message.reason);
    const pending = this.#pending.get(message.id);
    if (!pending) return;
    this.#pending.delete(message.id);
    clearTimeout(pending.timer);
    if (message.type === 'failed') {
      pending.reject(new GattCarrierError(message.reason));
      this.lose(message.reason);
      return;
    }
    pending.resolve(message);
  }

  /**
   * The carrier is gone (the channel closed, or the plugin said so). Idempotent: the first reason stays. Listeners
   * hear it unless it follows the sidecar's own `disconnect()`.
   */
  lose(reason: CarrierReason): void {
    if (this.#lost) return;
    this.#lost = reason;
    this.#connected = false;
    for (const pending of this.#pending.values()) {
      clearTimeout(pending.timer);
      pending.reject(new GattCarrierError(reason));
    }
    this.#pending.clear();
    if (this.#closing) return;
    for (const listener of this.#onLost) listener(reason);
  }

  #request(request: GattRequest, timeoutMs = this.timeoutMs): Promise<Answer> {
    if (this.#lost) return Promise.reject(new GattCarrierError(this.#lost));
    const id = this.#nextId++;
    return new Promise<Answer>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#pending.delete(id);
        reject(new GattCarrierError('carrier_error'));
        this.lose('carrier_error');
      }, timeoutMs);
      timer.unref();
      this.#pending.set(id, { resolve, reject, timer });
      this.send({ type: 'request', id, request });
    });
  }
}
