import type { CarrierReason } from '@attraccess/matter-contract';

/**
 * The remote GATT carrier seam: whoever moves the GATT bytes of a Bluetooth commissioning (the admin's browser through
 * the plugin, or an Attractap reader through the plugin's BLE transport). It knows nothing of BTP or Matter: it
 * connects to service FFF6, writes C1, delivers C2 indications in order, reads C3 and disconnects. All BTP framing,
 * acknowledgements and windowing happen once, in matter.js's `BtpSessionHandler` (see `BtpChannel`).
 */
export interface GattCarrier {
  /** Connects and discovers service FFF6. Resolves with the negotiated ATT MTU (23..517). */
  connect(signal?: AbortSignal): Promise<{ mtu: number }>;
  /**
   * Writes one BTP segment to C1 with response. Calls are carried out in call order; the promise settles when the
   * carrier answered. Callers that keep the BTP window full do not await it before the next write. The carrier
   * subscribes to C2 right after the first write (the BTP handshake request), the order Matter requires of a central.
   */
  write(segment: Uint8Array): Promise<void>;
  /** Reads C3 (additional commissioning data). */
  read(): Promise<Uint8Array>;
  /** Unsubscribes and disconnects. Idempotent, never throws. */
  disconnect(): Promise<void>;
  /** C2 indications in arrival order. One listener. */
  onIndication(listener: (segment: Uint8Array) => void): void;
  /**
   * The carrier lost the link on its own (or failed a request). Fires at most once, and not for the loss that follows
   * `disconnect()`. Adds a listener.
   */
  onLost(listener: (reason: CarrierReason) => void): void;
}

/** A carrier request failed; `reason` is a cause only, never data. */
export class GattCarrierError extends Error {
  constructor(readonly reason: CarrierReason) {
    super(`The Bluetooth carrier failed: ${reason}`);
    this.name = 'GattCarrierError';
  }
}
