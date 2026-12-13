import type { CarrierReason } from '@attraccess/matter-contract';
import type { PluginBleNotificationStream, PluginBleSession } from '@attraccess/plugins-backend-sdk';
import { CarrierFailure, carrierReasonOf, type GattCarrier } from './carrier';

/**
 * A carrier over the plugin BLE transport: one Attractap reader or BLE Bridge session. The session is opened before
 * the carrier is built (the connect), so `connect` only reports the MTU. Writes go to C1 with response, reads to C3.
 * C2 is subscribed right after the first write, the BTP handshake request: a device built on the Matter SDK ignores a
 * subscription that comes before it, then waits in vain for one and hangs up after 15 seconds.
 * The first failure or session end loses the carrier with its cause; the owner closes and deletes the endpoint.
 */
export class ReaderGattCarrier implements GattCarrier {
  readonly #lost = new Set<(reason: CarrierReason) => void>();
  #indication: ((segment: Uint8Array) => void) | undefined;
  #stream: PluginBleNotificationStream | undefined;
  #lostReason: CarrierReason | undefined;
  #subscribed = false;
  #ended = false;

  constructor(private readonly session: PluginBleSession) {
    void session.closed.then(({ reason }) => {
      // The close this carrier asked for is no loss.
      if (this.#ended) return;
      // The administrator turned plugin access off: that is its own actionable cause, not a plain disconnect.
      this.lose(reason === 'reader-access-revoked' ? 'reader_access_denied' : 'disconnected');
    });
  }

  async connect(): Promise<{ mtu: number }> {
    if (this.#lostReason) throw new CarrierFailure(this.#lostReason);
    return { mtu: this.session.mtu };
  }

  async write(segment: Uint8Array): Promise<void> {
    if (this.#lostReason) throw new CarrierFailure(this.#lostReason);
    try {
      // BTP C1 is a write with response: the device acknowledges each fragment at the ATT level.
      await this.session.write('c1', segment);
      if (!this.#subscribed) {
        this.#subscribed = true;
        this.#stream = await this.session.subscribe('c2');
        void this.consume(this.#stream);
      }
    } catch (error) {
      throw this.fail(error);
    }
  }

  async read(): Promise<Uint8Array> {
    if (this.#lostReason) throw new CarrierFailure(this.#lostReason);
    try {
      return await this.session.read('c3');
    } catch (error) {
      throw this.fail(error);
    }
  }

  /** A requested disconnect: ends silently (no lost listener hears of it), and later operations fail. */
  async disconnect(): Promise<void> {
    this.#ended = true;
    this.#lostReason ??= 'disconnected';
    await this.#stream?.unsubscribe().catch(() => undefined);
    await this.session.close().catch(() => undefined);
  }

  onIndication(listener: (segment: Uint8Array) => void): void {
    this.#indication = listener;
  }

  onLost(listener: (reason: CarrierReason) => void): void {
    this.#lost.add(listener);
  }

  /** The session is gone (its end, a failed request): report the cause once. */
  lose(reason: CarrierReason): void {
    if (this.#lostReason || this.#ended) return;
    this.#lostReason = reason;
    for (const listener of this.#lost) listener(reason);
  }

  private async consume(stream: PluginBleNotificationStream): Promise<void> {
    try {
      for await (const notification of stream) {
        if (this.#lostReason) return;
        this.#indication?.(notification.value);
      }
    } catch {
      // A broken stream is a lost link; `session.closed` reports the specific cause.
      if (!this.#ended) this.lose('disconnected');
    }
  }

  private fail(error: unknown): CarrierFailure {
    const reason = carrierReasonOf(error);
    this.lose(reason);
    return new CarrierFailure(reason, { cause: error });
  }
}
