import type { CarrierReason } from '@attraccess/matter-contract';
import { Bytes } from '@matter/main';
import { BtpSessionHandler } from '@matter/main/protocol';
import { GattCarrierError, type GattCarrier } from './gatt-carrier';

/**
 * A fake GATT carrier whose far end is a real matter.js BTP peripheral: the device side of a Bluetooth commissioning
 * without a radio. Writes reach the peripheral, its packets come back as C2 indications. Writes can be held to see how
 * many segments the central keeps in flight.
 */
export class FakeGattCarrier implements GattCarrier {
  readonly writes: Uint8Array[] = [];
  /** Matter messages the peripheral received, reassembled. */
  readonly received: Uint8Array[] = [];
  peripheral: BtpSessionHandler | undefined;
  connected = false;
  disconnects = 0;
  /** While set, write answers wait until `releaseWrites()`. */
  holdWrites = false;
  /** Never answer the handshake (a device that does not speak BTP). */
  silent = false;
  #held: (() => void)[] = [];
  #indication: ((segment: Uint8Array) => void) | undefined;
  readonly #lost = new Set<(reason: CarrierReason) => void>();
  #gone: CarrierReason | undefined;

  constructor(
    readonly mtu = 247,
    private readonly peripheralWindow = 4,
  ) {}

  async connect(): Promise<{ mtu: number }> {
    if (this.#gone) throw new GattCarrierError(this.#gone);
    this.connected = true;
    return { mtu: this.mtu };
  }

  async write(segment: Uint8Array): Promise<void> {
    if (this.#gone) throw new GattCarrierError(this.#gone);
    this.writes.push(segment);
    if (this.holdWrites) await new Promise<void>((resolve) => this.#held.push(resolve));
    if (this.#gone) throw new GattCarrierError(this.#gone);
    if (!this.peripheral) {
      if (this.silent) return;
      this.peripheral = await BtpSessionHandler.createFromHandshakeRequest(
        this.mtu - 3,
        Bytes.of(withWindow(segment, this.peripheralWindow)),
        async (data) => this.#indicate(data),
        async () => undefined,
        async (message) => void this.received.push(Bytes.of(message)),
      );
      return;
    }
    await this.peripheral.handleIncomingBleData(Bytes.of(segment));
  }

  async read(): Promise<Uint8Array> {
    return Uint8Array.of(0x15, 0x18);
  }

  async disconnect(): Promise<void> {
    if (!this.connected) return;
    this.connected = false;
    this.disconnects++;
  }

  onIndication(listener: (segment: Uint8Array) => void): void {
    this.#indication = listener;
  }

  onLost(listener: (reason: CarrierReason) => void): void {
    this.#lost.add(listener);
  }

  releaseWrites(): void {
    this.holdWrites = false;
    for (const release of this.#held.splice(0)) release();
  }

  /** The carrier loses the link on its own. */
  lose(reason: CarrierReason = 'disconnected'): void {
    if (this.#gone) return;
    this.#gone = reason;
    this.connected = false;
    for (const listener of this.#lost) listener(reason);
    this.releaseWrites();
  }

  /** The peripheral sends a Matter message to the central. */
  async deviceSends(message: Uint8Array): Promise<void> {
    await this.peripheral?.sendMatterMessage(Bytes.of(message));
  }

  async close(): Promise<void> {
    await this.peripheral?.close().catch(() => undefined);
  }

  #indicate(data: Bytes): void {
    // Asynchronous like a radio: the central sees the indication after the write that caused it returned.
    const segment = Bytes.of(data);
    setImmediate(() => this.#indication?.(segment));
  }
}

/** The handshake request with the peripheral's own receive window, so tests decide how many segments may be in flight. */
function withWindow(request: Uint8Array, window: number): Uint8Array {
  const copy = Uint8Array.from(request);
  copy[copy.length - 1] = Math.min(copy[copy.length - 1], window);
  return copy;
}
