import type { CarrierReason } from '@attraccess/matter-contract';
import { PluginBleError, PluginBleErrorCode } from '@attraccess/plugins-backend-sdk';

/**
 * The plugin's end of a remote GATT carrier: the same five operations the sidecar's BLE seam needs. The carrier knows
 * nothing of BTP or Matter; all framing happens once, in the sidecar's matter.js `BtpSessionHandler`.
 */
export interface GattCarrier {
  connect(signal?: AbortSignal): Promise<{ mtu: number }>;
  write(segment: Uint8Array): Promise<void>;
  read(): Promise<Uint8Array>;
  disconnect(): Promise<void>;
  onIndication(listener: (segment: Uint8Array) => void): void;
  onLost(listener: (reason: CarrierReason) => void): void;
}

/** Maps a BLE transport failure to the carrier cause the sidecar reports to the administrator. */
export function carrierReasonOf(error: unknown): CarrierReason {
  const code = error instanceof PluginBleError ? error.code : undefined;
  switch (code) {
    case PluginBleErrorCode.READER_BUSY:
      return 'reader_busy';
    case PluginBleErrorCode.READER_OFFLINE:
    case PluginBleErrorCode.TRANSPORT_UNAVAILABLE:
    case PluginBleErrorCode.NOT_READY:
    case PluginBleErrorCode.READER_NOT_FOUND:
      return 'reader_offline';
    case PluginBleErrorCode.READER_UNSUPPORTED:
      return 'reader_firmware';
    case PluginBleErrorCode.READER_ACCESS_DENIED:
      return 'reader_access_denied';
    case PluginBleErrorCode.DEVICE_NOT_FOUND:
    case PluginBleErrorCode.CONNECTION_FAILED:
      return 'out_of_range';
    case PluginBleErrorCode.ENDPOINT_CONFLICT:
    case PluginBleErrorCode.ENDPOINT_BUSY:
      return 'endpoint_conflict';
    case PluginBleErrorCode.DISCONNECTED:
    case PluginBleErrorCode.SESSION_CLOSED:
      return 'disconnected';
    default:
      return 'carrier_error';
  }
}

/** A carrier gave up: the reason is a typed cause, never data. */
export class CarrierFailure extends Error {
  constructor(
    readonly reason: CarrierReason,
    options?: { cause?: unknown },
  ) {
    super(`The Bluetooth carrier failed: ${reason}`, options);
    this.name = 'CarrierFailure';
  }
}

/**
 * A carrier that already failed with a known cause: the reader could not open a session, the tab never subscribed, or
 * the link was lost before the sidecar's channel attached. Every operation fails with that cause, so the sidecar
 * reports it instead of running into its own attach or request timeout.
 */
export class FailedCarrier implements GattCarrier {
  constructor(readonly reason: CarrierReason) {}
  connect(): Promise<{ mtu: number }> {
    return Promise.reject(new CarrierFailure(this.reason));
  }
  write(): Promise<void> {
    return Promise.reject(new CarrierFailure(this.reason));
  }
  read(): Promise<Uint8Array> {
    return Promise.reject(new CarrierFailure(this.reason));
  }
  async disconnect(): Promise<void> {
    // Nothing to disconnect.
  }
  onIndication(): void {
    // Never any.
  }
  onLost(): void {
    // It has nothing left to lose: every operation already fails with its cause.
  }
}
