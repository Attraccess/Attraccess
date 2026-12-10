// Test-only: a factory-new Wi-Fi OnOff light that is commissionable over Bluetooth only, without a radio. Its BLE side
// is a simulated GATT server (`VirtualBleDevice.gatt`) that a test wires to whatever carries GATT bytes: a fake reader,
// a mocked browser, or the sidecar's carrier directly. Joining "Wi-Fi" checks the SSID and passphrase the device was
// started with; the device is on the loopback IP network all along, so a controller reaches it operationally after
// that. Excluded from the shipped build (tsconfig.app.json) like every module here.
import { Bytes, ChannelType, Endpoint, Environment, Logger, LogLevel, ServerNode, VendorId } from '@matter/main';
import type { Channel, Transport } from '@matter/main';
import { NetworkCommissioningServer } from '@matter/main/behaviors';
import { NetworkCommissioning } from '@matter/main/clusters';
import { OnOffLightDevice } from '@matter/main/devices';
import { Ble, BleChannel, BleError, BtpSessionHandler, type BlePeripheralInterface } from '@matter/main/protocol';
import { NodeJsEnvironment } from '@matter/nodejs';
import { randomCommissioningCredentials, setupCodesFor, type SetupCodes } from './virtual-device';

const TEST_VENDOR_ID = 0xfff1;
const TEST_PRODUCT_ID = 0x8000;
/** C3 (additional commissioning data): a minimal TLV structure; controllers only read it. */
const C3_VALUE = Uint8Array.of(0x15, 0x18);

/** What the simulated radio reports about the link: the GATT side a carrier drives. */
export interface VirtualGattServer {
  /** The FFF6 service data of the device's commissionable advertisement, while it advertises. */
  serviceData(): Uint8Array | undefined;
  /** A central connects; the ATT MTU it negotiated. Throws when the device does not accept connections. */
  connect(mtu?: number): void;
  /** A write to C1 (with response). Resolves once the device took it. */
  write(value: Uint8Array): Promise<void>;
  /** A read of C3. */
  read(): Uint8Array;
  /** C2 indications the device sends while a central is subscribed. */
  onIndication(listener: (value: Uint8Array) => void): () => void;
  /** The device drops the link on its own (it left for Wi-Fi, or the test called `dropLink`). */
  onLinkLost(listener: () => void): () => void;
  /** The central disconnects. */
  disconnect(): Promise<void>;
}

export type VirtualBleDeviceOptions = {
  storageDir: string;
  port: number;
  wifi: { ssid: string; passphrase: string };
  /**
   * `false` (default): the device drops Bluetooth when it joins Wi-Fi, like most Wi-Fi devices. `true`: it keeps the
   * link and answers `connectNetwork` over it.
   */
  concurrent?: boolean;
  /** When set, the device ignores the BTP handshake (something that is not a Matter device). */
  silent?: boolean;
  name?: string;
};

export type VirtualBleDevice = {
  passcode: number;
  discriminator: number;
  codes: SetupCodes;
  node: ServerNode;
  endpoint: Endpoint;
  gatt: VirtualGattServer;
  /** Whether the device joined the Wi-Fi network. */
  joinedWifi(): boolean;
  /** The device loses the Bluetooth link now (out of range, power cut on the radio). */
  dropLink(): Promise<void>;
  onOff(): boolean;
  fabricIds(): string[];
  stop(): Promise<void>;
};

/** The FFF6 service data inside a BLE advertisement (AD type 0x16 with the 16-bit UUID 0xFFF6). */
export function fff6ServiceData(advertisement: Uint8Array): Uint8Array | undefined {
  for (let at = 0; at < advertisement.length;) {
    const length = advertisement[at];
    if (length === 0) break;
    const type = advertisement[at + 1];
    if (type === 0x16 && advertisement[at + 2] === 0xf6 && advertisement[at + 3] === 0xff) {
      return advertisement.slice(at + 4, at + 1 + length);
    }
    at += 1 + length;
  }
  return undefined;
}

/** The device end of one BTP session: matter.js's peripheral handler. */
class PeripheralChannel extends BleChannel {
  readonly name = 'ble://virtual-central';
  readonly #closeListeners = new Set<() => void>();
  #closed = false;

  constructor(private readonly btp: () => BtpSessionHandler | undefined) {
    super();
  }

  async send(data: Bytes): Promise<void> {
    const btp = this.btp();
    if (!btp || this.#closed) throw new BleError('The Bluetooth link is closed.');
    await btp.sendMatterMessage(data);
  }

  async close(): Promise<void> {
    if (this.#closed) return;
    this.#closed = true;
    await this.btp()
      ?.close()
      .catch(() => undefined);
    this.emitClosed();
    for (const listener of this.#closeListeners) listener();
  }

  onClose(listener: () => void): Transport.Listener {
    this.#closeListeners.add(listener);
    return { close: async () => void this.#closeListeners.delete(listener) };
  }

  [Symbol.asyncIterator](): AsyncIterator<Bytes> {
    throw new BleError('A BLE channel is message based.');
  }
}

/** The radio: the device's BLE peripheral interface and the GATT server a test drives. */
class VirtualRadio implements BlePeripheralInterface, VirtualGattServer {
  #advertisement: Uint8Array | undefined;
  #mtu = 0;
  #btp: BtpSessionHandler | undefined;
  #channel: PeripheralChannel | undefined;
  readonly #listeners = new Set<(channel: Channel<Bytes>, data: Bytes) => void>();
  readonly #indications = new Set<(value: Uint8Array) => void>();
  readonly #disconnects = new Set<() => void>();

  constructor(private readonly silent: boolean) {}

  // BlePeripheralInterface (the device side).
  onData(listener: (channel: Channel<Bytes>, data: Bytes) => void): Transport.Listener {
    this.#listeners.add(listener);
    return { close: async () => void this.#listeners.delete(listener) };
  }

  supports(type: ChannelType): boolean {
    return type === ChannelType.BLE;
  }

  async openChannel(): Promise<Channel<Bytes>> {
    throw new BleError('A peripheral does not open channels.');
  }

  async advertise(advertiseData: Bytes): Promise<void> {
    this.#advertisement = Bytes.of(advertiseData);
  }

  async stopAdvertising(): Promise<void> {
    this.#advertisement = undefined;
  }

  async close(): Promise<void> {
    this.#advertisement = undefined;
    await this.#endLink();
  }

  // VirtualGattServer (the air side).
  serviceData(): Uint8Array | undefined {
    return this.#advertisement && fff6ServiceData(this.#advertisement);
  }

  connect(mtu = 247): void {
    if (!this.#advertisement) throw new BleError('The device does not advertise.');
    this.#mtu = mtu;
  }

  async write(value: Uint8Array): Promise<void> {
    if (!this.#mtu) throw new BleError('Not connected.');
    if (this.#btp) return this.#btp.handleIncomingBleData(Bytes.of(value));
    if (this.silent) return;
    const channel = new PeripheralChannel(() => this.#btp);
    this.#channel = channel;
    this.#btp = await BtpSessionHandler.createFromHandshakeRequest(
      this.#mtu - 3,
      Bytes.of(value),
      async (data) => this.#indicate(Bytes.of(data)),
      async () => this.#endLink(),
      async (message) => {
        for (const listener of this.#listeners) listener(channel, message);
      },
    );
  }

  read(): Uint8Array {
    return C3_VALUE;
  }

  onIndication(listener: (value: Uint8Array) => void): () => void {
    this.#indications.add(listener);
    return () => this.#indications.delete(listener);
  }

  onLinkLost(listener: () => void): () => void {
    this.#disconnects.add(listener);
    return () => this.#disconnects.delete(listener);
  }

  async disconnect(): Promise<void> {
    this.#mtu = 0;
    await this.#closeSession();
  }

  /** The device ends the link on its own. */
  async drop(): Promise<void> {
    if (!this.#mtu) return;
    await this.#endLink();
  }

  async #endLink(): Promise<void> {
    const connected = this.#mtu > 0;
    this.#mtu = 0;
    await this.#closeSession();
    if (connected) for (const listener of this.#disconnects) listener();
  }

  async #closeSession(): Promise<void> {
    const channel = this.#channel;
    this.#channel = undefined;
    this.#btp = undefined;
    await channel?.close();
  }

  #indicate(value: Uint8Array): void {
    // Asynchronous like a radio: the indication arrives after the write that caused it was answered.
    setImmediate(() => {
      for (const listener of this.#indications) listener(value);
    });
  }
}

class VirtualBle extends Ble {
  constructor(readonly radio: VirtualRadio) {
    super();
  }
  get peripheralInterface(): BlePeripheralInterface {
    return this.radio;
  }
  get centralInterface(): Transport {
    throw new BleError('The virtual device is not a central.');
  }
  get scanner(): never {
    throw new BleError('The virtual device does not scan.');
  }
}

type WifiState = {
  ssid: string;
  passphrase: string;
  concurrent: boolean;
  joined: boolean;
  radio: VirtualRadio;
  /** What the commissioner offered with `addOrUpdateWiFiNetwork`. */
  offered?: { ssid: string; passphrase: string };
};

/** Wi-Fi network commissioning that "joins" when the SSID and passphrase match the device's configuration. */
function wifiCommissioning(wifi: WifiState) {
  const { Success, NetworkIdNotFound, AuthFailure, NetworkNotFound } = NetworkCommissioning.NetworkCommissioningStatus;
  return class VirtualWifiCommissioningServer extends NetworkCommissioningServer.with('WiFiNetworkInterface') {
    override scanNetworks({ ssid }: { ssid?: Bytes | null }) {
      const visible = !ssid || Bytes.toString(ssid) === wifi.ssid;
      return {
        networkingStatus: Success,
        wiFiScanResults: visible
          ? [
              {
                security: { wpa2Personal: true },
                ssid: Bytes.fromString(wifi.ssid),
                bssid: Bytes.of(Uint8Array.of(1, 2, 3, 4, 5, 6)),
                channel: 6,
                wiFiBand: NetworkCommissioning.WiFiBand['2G4'],
                rssi: -50,
              },
            ]
          : [],
      };
    }

    override addOrUpdateWiFiNetwork({ ssid, credentials }: { ssid: Bytes; credentials: Bytes }) {
      // Remembers what it was given; whether it works shows on connect, as on a real device.
      wifi.offered = { ssid: Bytes.toString(ssid), passphrase: Bytes.toString(credentials) };
      this.state.networks = [{ networkId: Bytes.of(ssid), connected: false }];
      return { networkingStatus: Success, networkIndex: 0 };
    }

    override removeNetwork() {
      this.state.networks = [];
      return { networkingStatus: Success, networkIndex: 0 };
    }

    override reorderNetwork() {
      return { networkingStatus: Success, networkIndex: 0 };
    }

    override async connectNetwork({ networkId }: { networkId: Bytes }) {
      const offered = wifi.offered;
      if (!offered || Bytes.toString(networkId) !== offered.ssid) {
        return { networkingStatus: NetworkIdNotFound, errorValue: null };
      }
      if (offered.ssid !== wifi.ssid) return { networkingStatus: NetworkNotFound, errorValue: null };
      if (offered.passphrase !== wifi.passphrase) return { networkingStatus: AuthFailure, errorValue: null };
      wifi.joined = true;
      this.state.networks = [{ networkId: Bytes.of(networkId), connected: true }];
      this.state.lastNetworkingStatus = Success;
      // A non-concurrent device switches its radio to Wi-Fi: the Bluetooth link goes away before it can answer.
      if (!wifi.concurrent) setTimeout(() => void wifi.radio.drop(), 50);
      return { networkingStatus: Success, errorValue: null };
    }
  };
}

/**
 * Starts the device: factory new, advertising FFF6 over the simulated radio, not on any fabric, discoverable on the
 * IP network only once a fabric was added (it advertises Bluetooth only while uncommissioned).
 */
export async function startVirtualBleDevice(options: VirtualBleDeviceOptions): Promise<VirtualBleDevice> {
  Logger.level = LogLevel.ERROR;
  const credentials = randomCommissioningCredentials();
  const radio = new VirtualRadio(options.silent ?? false);
  const wifi: WifiState = {
    ...options.wifi,
    concurrent: options.concurrent ?? false,
    joined: false,
    radio,
  };
  const environment: Environment = NodeJsEnvironment();
  environment.vars.set('path.root', options.storageDir);
  environment.vars.set('storage.path', options.storageDir);
  environment.vars.set('runtime.signals', false);
  environment.vars.set('runtime.unhandlederrors', false);
  environment.set(Ble, new VirtualBle(radio));
  const name = options.name ?? 'Virtual Bluetooth light';
  const serial = `ble-${credentials.discriminator}-${credentials.passcode}`;
  const node = await ServerNode.create(ServerNode.RootEndpoint.with(wifiCommissioning(wifi)), {
    environment,
    id: serial,
    network: { port: options.port, ble: true, discoveryCapabilities: { ble: true, onIpNetwork: false } },
    commissioning: credentials,
    productDescription: { deviceType: OnOffLightDevice.deviceType, name },
    generalCommissioning: { supportsConcurrentConnection: wifi.concurrent },
    networkCommissioning: {
      maxNetworks: 1,
      interfaceEnabled: true,
      scanMaxTimeSeconds: 3,
      connectMaxTimeSeconds: 5,
      supportedWiFiBands: [NetworkCommissioning.WiFiBand['2G4']],
      networks: [],
      lastNetworkingStatus: null,
      lastNetworkId: null,
      lastConnectErrorValue: null,
    },
    basicInformation: {
      vendorName: 'Attraccess tests',
      vendorId: VendorId(TEST_VENDOR_ID),
      nodeLabel: name,
      productName: name,
      productLabel: name,
      productId: TEST_PRODUCT_ID,
      serialNumber: serial,
      uniqueId: `${serial}-u`,
      hardwareVersion: 1,
      hardwareVersionString: '1',
      softwareVersion: 1,
      softwareVersionString: '1',
    },
  } as never);
  const endpoint = new Endpoint(OnOffLightDevice, { id: 'light' });
  try {
    await node.add(endpoint);
    await node.start();
  } catch (error) {
    await node.close().catch(() => undefined);
    throw error;
  }
  return {
    ...credentials,
    codes: setupCodesFor(credentials, { ble: true }),
    node,
    endpoint,
    gatt: radio,
    joinedWifi: () => wifi.joined,
    dropLink: () => radio.drop(),
    onOff: () => Boolean((endpoint.state as unknown as { onOff: { onOff: boolean } }).onOff.onOff),
    fabricIds: () => Object.values(node.state.operationalCredentials.fabrics).map((fabric) => String(fabric.fabricId)),
    stop: () => node.close(),
  };
}
