import { Bytes, Transport } from '@matter/main';
import { BleChannel, BleDisconnectedError, BtpCodec, BtpSessionHandler, MatterBle } from '@matter/main/protocol';
import { BTP_CLIENT_WINDOW, type CarrierReason } from '@attraccess/matter-contract';
import type { GattCarrier } from './gatt-carrier';

export { BTP_CLIENT_WINDOW };

/** The BTP versions this central offers: matter.js speaks version 4 only. */
const OFFERED_VERSIONS = [4, 0, 0, 0, 0, 0, 0, 0];

export type BtpChannelOptions = {
  /** The device's address as discovery reported it (diagnostics only). */
  address: string;
  abort?: AbortSignal;
  /** The handshake response must arrive within this (Matter's BTP_CONN_RSP_TIMEOUT by default). */
  handshakeTimeoutMs?: number;
  /** Matter messages that arrived complete. */
  onMessage: (channel: BtpChannel, message: Bytes) => void;
  /** The carrier lost the link on its own; called before the channel closes. */
  onLost?: (reason: CarrierReason) => void;
};

/** A carrier write that failed: the link is gone, so the BTP session ends as a disconnect. */
class CarrierWriteError extends BleDisconnectedError {}

/**
 * A Matter BLE channel over a remote GATT carrier, as a BLE central. The BTP handshake is done here; everything after
 * it (segmentation, reassembly, acknowledgements, window, timers) is matter.js's `BtpSessionHandler`.
 *
 * Writes are handed to the carrier without waiting for its answer, so `BtpSessionHandler` can queue several segments
 * up to the device's receive window and the sidecar never waits a round trip per segment. Whether they are in flight
 * over the air at once is the carrier's matter: the plugin's side of the channel keeps them queued in order, but on the
 * reader path the host's BLE session runs one GATT operation at a time, so each C1 write there still waits for the
 * previous one's response. A write the carrier fails ends the channel as a disconnect.
 */
export class BtpChannel extends BleChannel {
  readonly name: string;
  #btp: BtpSessionHandler | undefined;
  #closed = false;
  readonly #closeListeners = new Set<() => void>();

  private constructor(
    private readonly carrier: GattCarrier,
    private readonly options: BtpChannelOptions,
  ) {
    super();
    this.name = `ble://${options.address}`;
  }

  /** Connects the carrier, runs the BTP handshake and returns the open channel. */
  static async open(carrier: GattCarrier, options: BtpChannelOptions): Promise<BtpChannel> {
    const channel = new BtpChannel(carrier, options);
    try {
      await channel.#handshake();
    } catch (error) {
      await channel.close();
      throw error;
    }
    return channel;
  }

  async #handshake(): Promise<void> {
    const { abort, handshakeTimeoutMs = MatterBle.BTP_CONN_RSP_TIMEOUT } = this.options;
    let lost: (reason: CarrierReason) => void = () => undefined;
    let indication: (segment: Uint8Array) => void = () => undefined;
    this.carrier.onLost((reason) => lost(reason));
    this.carrier.onIndication((segment) => indication(segment));

    const { mtu } = await this.carrier.connect(abort);
    const segmentSize = MatterBle.btpSegmentSizeFromAttMtu(mtu);
    const response = await new Promise<Uint8Array>((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new BleDisconnectedError('No BTP handshake response.')),
        handshakeTimeoutMs,
      );
      timer.unref?.();
      const onAbort = () => reject(new BleDisconnectedError('The BTP handshake was aborted.'));
      abort?.addEventListener('abort', onAbort, { once: true });
      const done = () => {
        clearTimeout(timer);
        abort?.removeEventListener('abort', onAbort);
      };
      indication = (segment) => {
        done();
        resolve(segment);
      };
      lost = () => {
        done();
        reject(new BleDisconnectedError('The Bluetooth link was lost during the BTP handshake.'));
      };
      const request = BtpCodec.encodeBtpHandshakeRequest({
        versions: OFFERED_VERSIONS,
        attMtu: segmentSize,
        clientWindowSize: BTP_CLIENT_WINDOW,
      });
      this.carrier.write(Bytes.of(request)).catch(() => {
        done();
        reject(new BleDisconnectedError('The BTP handshake request could not be written.'));
      });
    });

    this.#btp = await BtpSessionHandler.createAsCentral(
      Bytes.of(response),
      (segment) => this.#write(segment),
      () => this.#disconnect(),
      async (message) => this.options.onMessage(this, message),
      segmentSize,
    );
    this.#btp.closed.once(() => void this.close());
    indication = (segment) => {
      void this.#btp?.handleIncomingBleData(Bytes.of(segment)).catch(() => void this.close());
    };
    lost = (reason) => {
      this.options.onLost?.(reason);
      void this.close();
    };
  }

  /** Hands the segment to the carrier and returns at once, so segments queue up to the window; a failed write ends it. */
  async #write(segment: Bytes): Promise<void> {
    if (this.#closed) throw new CarrierWriteError('The Bluetooth channel is closed.');
    this.carrier.write(Bytes.of(segment)).catch(() => void this.close());
  }

  async #disconnect(): Promise<void> {
    await this.carrier.disconnect();
  }

  async send(data: Bytes): Promise<void> {
    if (this.#closed || !this.#btp) throw new BleDisconnectedError('The Bluetooth channel is closed.');
    await this.#btp.sendMatterMessage(data);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    const btp = this.#btp;
    this.#btp = undefined;
    try {
      if (btp) await btp.close();
    } catch {
      // Closing is best effort: the carrier disconnects below in any case.
    }
    await this.carrier.disconnect();
    this.emitClosed();
    for (const listener of this.#closeListeners) listener();
    this.#closeListeners.clear();
  }

  get isClosed(): boolean {
    return this.#closed;
  }

  onClose(listener: () => void): Transport.Listener {
    this.#closeListeners.add(listener);
    return { close: async () => void this.#closeListeners.delete(listener) };
  }

  /** Messages reach the exchange manager through the central interface's `onData`, never through this iterator. */
  [Symbol.asyncIterator](): AsyncIterator<Bytes> {
    return { next: async () => ({ value: undefined as unknown as Bytes, done: true }) };
  }
}
