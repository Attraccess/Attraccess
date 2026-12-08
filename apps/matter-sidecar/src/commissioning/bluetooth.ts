import { BLE_ATTACH_TIMEOUT_MS, type BleDevice, type CarrierReason } from '@attraccess/matter-contract';
import { ApiError } from '../api-error';
import { GattCarrierError } from '../ble/gatt-carrier';
import { encodeCommissionableServiceData, type RemoteBle } from '../ble/remote-ble';
import type { SocketGattCarrier } from '../ble/socket-carrier';
import type { DecodedSetupCode } from './code';

/** No carrier attached in time, or the carrier could not reach the device. */
export class CarrierUnavailableError extends Error {
  constructor(readonly reason: CarrierReason) {
    super(`The Bluetooth carrier is unavailable: ${reason}`);
    this.name = 'CarrierUnavailableError';
  }
}

/**
 * Whether the advertised device contradicts the setup code. Unknown fields never reject; a manual code names only the
 * 4-bit short discriminator, which is the top of the 12-bit one.
 */
export function deviceMismatch(device: BleDevice, code: DecodedSetupCode): boolean {
  if (device.discriminator !== undefined) {
    if (code.discriminator !== undefined && device.discriminator !== code.discriminator) return true;
    if (code.shortDiscriminator !== undefined && device.discriminator >> 8 !== code.shortDiscriminator) return true;
  }
  if (device.vendorId && code.vendorId && device.vendorId !== code.vendorId) return true;
  if (device.productId && code.productId && device.productId !== code.productId) return true;
  return false;
}

/**
 * The FFF6 service data the BLE scanner gets for the offered device: what the carrier saw, completed from the setup code
 * where the carrier saw nothing (a browser chooser shows no advertisement). Only ever describes the one chosen device.
 */
export function offeredServiceData(device: BleDevice, code: DecodedSetupCode): Uint8Array {
  const discriminator =
    device.discriminator ?? code.discriminator ?? (code.shortDiscriminator !== undefined ? code.shortDiscriminator << 8 : 0);
  return encodeCommissionableServiceData({
    discriminator,
    vendorId: device.vendorId ?? code.vendorId ?? 0,
    productId: device.productId ?? code.productId ?? 0,
  });
}

type Waiter = {
  resolve: (carrier: SocketGattCarrier) => void;
  reject: (error: Error) => void;
  release?: () => void;
  carrier?: SocketGattCarrier;
};

/**
 * Carriers of the Bluetooth sessions: a session waits here until the plugin attaches its carrier on the BLE channel,
 * then offers the device to matter.js through the sidecar's `RemoteBle`. Holds no secret.
 */
export class BluetoothCarriers {
  readonly #waiting = new Map<string, Waiter>();

  constructor(
    private readonly ble: RemoteBle,
    private readonly attachTimeoutMs = BLE_ATTACH_TIMEOUT_MS,
  ) {}

  /** Called from the BLE channel: hands the carrier to the waiting session. */
  attachCarrier(sessionId: string, carrier: SocketGattCarrier, release: () => void): void {
    const waiter = this.#waiting.get(sessionId);
    if (!waiter) throw new ApiError('not_found', 'There is no Bluetooth commissioning session waiting for a carrier.');
    if (waiter.carrier) throw new ApiError('busy', 'This session already has its carrier.');
    waiter.carrier = carrier;
    waiter.release = release;
    waiter.resolve(carrier);
  }

  /** Waits for the session's carrier; rejects when none attaches in time or the session is aborted. */
  waitFor(sessionId: string, signal: AbortSignal): Promise<SocketGattCarrier> {
    return new Promise<SocketGattCarrier>((resolve, reject) => {
      const timer = setTimeout(() => fail(new CarrierUnavailableError('carrier_error')), this.attachTimeoutMs);
      timer.unref();
      const onAbort = () => fail(new GattCarrierError('carrier_error'));
      const fail = (error: Error) => {
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        reject(error);
      };
      signal.addEventListener('abort', onAbort, { once: true });
      this.#waiting.set(sessionId, {
        resolve: (carrier) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          resolve(carrier);
        },
        reject: fail,
      });
    });
  }

  /**
   * Offers the device on the carrier to matter.js. Returns the function that
   * withdraws the device and releases the carrier (its channel closes).
   */
  offer(
    sessionId: string,
    carrier: SocketGattCarrier,
    serviceData: Uint8Array,
  ): () => Promise<void> {
    const withdraw = this.ble.offer({ address: `carrier-${sessionId}`, serviceData, carrier });
    return async () => {
      withdraw();
      await this.ble.closeChannels().catch(() => undefined);
      await carrier.disconnect().catch(() => undefined);
      this.end(sessionId);
    };
  }

  /** The session ended: its channel is released, a later attach is refused. */
  end(sessionId: string): void {
    const waiter = this.#waiting.get(sessionId);
    this.#waiting.delete(sessionId);
    waiter?.release?.();
  }
}
