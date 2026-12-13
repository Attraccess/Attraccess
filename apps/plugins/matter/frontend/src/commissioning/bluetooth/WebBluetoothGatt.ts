import type { CarrierReason } from './bluetoothApi';
import { MATTER_C1, MATTER_C2, MATTER_C3, MATTER_SERVICE } from './matterServiceData';
import type { MatterBluetoothDevice, MatterGattCharacteristic } from './webBluetoothTypes';

/** Chromium negotiates the ATT MTU on its own and does not report it; 247 matches what Chromium offers. */
const WEB_BLUETOOTH_MTU = 247;

/** A GATT step failed: a cause, never the bytes. */
export class GattFailure extends Error {
  constructor(readonly reason: CarrierReason) {
    super(`Bluetooth failed: ${reason}`);
    this.name = 'GattFailure';
  }
}

/**
 * The browser's GATT link to the chosen device, as the relay uses it: connect, write C1 with response, read C3,
 * disconnect. C2 is subscribed right after the first write, the BTP handshake request: a device built on the Matter SDK
 * ignores a subscription that comes before it, then waits in vain for one and hangs up after 15 seconds. Otherwise it
 * knows nothing of BTP: the sidecar frames the bytes.
 */
export class WebBluetoothGatt {
  #c1: MatterGattCharacteristic | undefined;
  #c2: MatterGattCharacteristic | undefined;
  #c3: MatterGattCharacteristic | undefined;
  #subscribed = false;
  #released = false;

  constructor(
    private readonly device: MatterBluetoothDevice,
    private readonly onIndication: (segment: Uint8Array) => void,
    private readonly onLost: (reason: CarrierReason) => void,
  ) {
    device.addEventListener('gattserverdisconnected', this.#disconnected);
  }

  async connect(): Promise<{ mtu: number }> {
    const gatt = this.device.gatt;
    if (!gatt) throw new GattFailure('browser_failed');
    try {
      const server = await gatt.connect();
      const service = await server.getPrimaryService(MATTER_SERVICE);
      [this.#c1, this.#c2] = await Promise.all([
        service.getCharacteristic(MATTER_C1),
        service.getCharacteristic(MATTER_C2),
      ]);
      this.#c3 = await service.getCharacteristic(MATTER_C3).catch(() => undefined);
      this.#c2.addEventListener('characteristicvaluechanged', this.#indicated);
      return { mtu: WEB_BLUETOOTH_MTU };
    } catch {
      throw new GattFailure(gatt.connected ? 'browser_failed' : 'out_of_range');
    }
  }

  async write(segment: Uint8Array): Promise<void> {
    if (!this.#c1) throw new GattFailure('browser_failed');
    try {
      await this.#c1.writeValueWithResponse(segment as Uint8Array<ArrayBuffer>);
      if (!this.#subscribed) {
        this.#subscribed = true;
        await this.#c2?.startNotifications();
      }
    } catch {
      throw new GattFailure(this.device.gatt?.connected ? 'browser_failed' : 'disconnected');
    }
  }

  async read(): Promise<Uint8Array> {
    if (!this.#c3) throw new GattFailure('browser_failed');
    try {
      const value = await this.#c3.readValue();
      return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
    } catch {
      throw new GattFailure('browser_failed');
    }
  }

  /** Disconnects on purpose: no loss is reported. */
  release(): void {
    if (this.#released) return;
    this.#released = true;
    this.#c2?.removeEventListener('characteristicvaluechanged', this.#indicated);
    this.device.removeEventListener('gattserverdisconnected', this.#disconnected);
    if (this.device.gatt?.connected) this.device.gatt.disconnect();
  }

  readonly #indicated = (event: Event) => {
    const value = (event.target as MatterGattCharacteristic).value;
    if (value)
      this.onIndication(new Uint8Array(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength)));
  };

  readonly #disconnected = () => {
    if (this.#released) return;
    this.release();
    this.onLost('disconnected');
  };
}
