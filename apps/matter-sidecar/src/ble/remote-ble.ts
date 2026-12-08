import type { CarrierReason } from '@attraccess/matter-contract';
import { Bytes, ChannelType, ServerAddress, type Channel, type Transport } from '@matter/main';
import {
  Ble,
  BleError,
  BleScanner,
  type BlePeripheral,
  type BlePeripheralInterface,
  type BleScannerClient,
} from '@matter/main/protocol';
import { BtpChannel } from './btp-channel';
import type { GattCarrier } from './gatt-carrier';

/** The device a carrier offers: one at a time, for the one Bluetooth commissioning that runs. */
export type OfferedDevice = {
  /** Opaque address the carrier uses for the device; matter.js keys its BLE record by it. */
  address: string;
  /** The FFF6 service data of the device's commissionable advertisement (as seen, or as the setup code names it). */
  serviceData: Uint8Array;
  carrier: GattCarrier;
  /** The carrier lost the link on its own. */
  onLost?: (reason: CarrierReason) => void;
};

/** FFF6 service data (Matter Core § 5.4.2.5.6): opcode 0, discriminator (12 bits), vendor ID, product ID, flags. */
export function encodeCommissionableServiceData(device: {
  discriminator: number;
  vendorId: number;
  productId: number;
}): Uint8Array {
  const data = new Uint8Array(8);
  const view = new DataView(data.buffer);
  data[0] = 0x00;
  view.setUint16(1, device.discriminator & 0x0fff, true);
  view.setUint16(3, device.vendorId, true);
  view.setUint16(5, device.productId, true);
  data[7] = 0x00;
  return data;
}

/** The scanner side: reports the offered device as the only BLE advertisement there is. */
class OfferScannerClient implements BleScannerClient {
  #callback: ((peripheral: BlePeripheral, data: Bytes) => void) | undefined;
  #scanning = false;

  constructor(private readonly offered: () => OfferedDevice | undefined) {}

  setDiscoveryCallback(callback: (peripheral: BlePeripheral, data: Bytes) => void): void {
    this.#callback = callback;
  }

  async startScanning(): Promise<void> {
    this.#scanning = true;
    this.report();
  }

  async stopScanning(): Promise<void> {
    this.#scanning = false;
  }

  isPeripheralReachable(address: string): boolean {
    return this.offered()?.address === address;
  }

  /** Reports the offered device while a discovery scans. */
  report(): void {
    const device = this.offered();
    if (!this.#scanning || !device || !this.#callback) return;
    this.#callback({ address: device.address }, Bytes.of(device.serviceData));
  }
}

/** The central side: opens BTP channels to the offered device over its carrier. */
class OfferCentralInterface implements Transport {
  readonly #listeners = new Set<(channel: Channel<Bytes>, data: Bytes) => void>();
  readonly #channels = new Set<BtpChannel>();

  constructor(private readonly offered: () => OfferedDevice | undefined) {}

  onData(listener: (channel: Channel<Bytes>, data: Bytes) => void): Transport.Listener {
    this.#listeners.add(listener);
    return { close: async () => void this.#listeners.delete(listener) };
  }

  supports(type: ChannelType): boolean {
    return type === ChannelType.BLE;
  }

  async openChannel(address: ServerAddress, options?: Transport.OpenChannelOptions): Promise<Channel<Bytes>> {
    const device = this.offered();
    if (!ServerAddress.isBle(address) || device?.address !== address.peripheralAddress) {
      throw new BleError('The Bluetooth device is not offered by any carrier.');
    }
    const channel = await BtpChannel.open(device.carrier, {
      address: device.address,
      abort: options?.abort,
      onMessage: (from, message) => {
        for (const listener of this.#listeners) listener(from, message);
      },
      onLost: device.onLost,
    });
    this.#channels.add(channel);
    channel.onClose(() => this.#channels.delete(channel));
    return channel;
  }

  async close(): Promise<void> {
    await Promise.allSettled([...this.#channels].map((channel) => channel.close()));
  }
}

/** The sidecar never advertises itself over Bluetooth: an inert peripheral side, in case matter.js asks for one. */
class InertPeripheralInterface implements BlePeripheralInterface {
  onData(): Transport.Listener {
    return { close: async () => undefined };
  }
  supports(): boolean {
    return false;
  }
  async openChannel(): Promise<Channel<Bytes>> {
    throw new BleError('The Matter sidecar is never a Bluetooth peripheral.');
  }
  async advertise(): Promise<void> {
    // Nothing to advertise: the sidecar is a commissioner only.
  }
  async stopAdvertising(): Promise<void> {
    // Nothing advertised.
  }
  async close(): Promise<void> {
    // Nothing open.
  }
}

/**
 * matter.js's `Ble` for the sidecar. It has no radio: the scanner and the central talk to the remote GATT carrier the
 * running Bluetooth commissioning offered (`offer`). Without an offer there is nothing to find or connect to, so
 * on-network commissioning and operation never touch it.
 */
export class RemoteBle extends Ble {
  #offered: OfferedDevice | undefined;
  readonly #client = new OfferScannerClient(() => this.#offered);
  readonly #scanner = new BleScanner(this.#client);
  readonly #central = new OfferCentralInterface(() => this.#offered);
  readonly #peripheral = new InertPeripheralInterface();

  get scanner() {
    return this.#scanner;
  }

  get centralInterface(): Transport {
    return this.#central;
  }

  get peripheralInterface(): BlePeripheralInterface {
    return this.#peripheral;
  }

  /** Offers the device for the running commissioning. Returns the function that withdraws it. */
  offer(device: OfferedDevice): () => void {
    this.#offered = device;
    this.#client.report();
    return () => {
      if (this.#offered === device) this.#offered = undefined;
    };
  }

  /** Closes the BTP channels still open (a commissioning that ended). */
  async closeChannels(): Promise<void> {
    await this.#central.close();
  }
}
