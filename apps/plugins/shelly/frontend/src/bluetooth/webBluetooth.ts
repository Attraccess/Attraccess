// Web Bluetooth entry point: availability check, device chooser and GATT
// connection. The plugin ships its own minimal type surface for the slice of
// `navigator.bluetooth` it uses, so it needs no `@types/web-bluetooth`.
import { withDeadline } from './deadline';
import { ShellyBleError } from './errors';
import {
  SHELLY_RPC_DATA,
  SHELLY_RPC_RX_CONTROL,
  SHELLY_RPC_SERVICE,
  SHELLY_RPC_TX_CONTROL,
  type GattCharacteristic,
  type RpcChannel,
} from './gatt';
import { ShellyBleRpc } from './rpc';

interface GattService {
  getCharacteristic(uuid: string): Promise<GattCharacteristic>;
}

interface GattServer {
  getPrimaryService(uuid: string): Promise<GattService>;
}

interface Gatt {
  connect(): Promise<GattServer>;
  disconnect(): void;
}

interface BluetoothDeviceLike {
  name?: string | null;
  gatt?: Gatt;
}

export interface BluetoothLike {
  requestDevice(options: {
    filters: Array<{ services: string[] } | { namePrefix: string }>;
    optionalServices: string[];
  }): Promise<BluetoothDeviceLike>;
}

/** `navigator.bluetooth`, or undefined on Firefox/Safari and outside a secure context. */
export function getBluetooth(): BluetoothLike | undefined {
  if (typeof window === 'undefined' || !window.isSecureContext) return undefined;
  return (navigator as { bluetooth?: BluetoothLike }).bluetooth;
}

export function isWebBluetoothAvailable(): boolean {
  return getBluetooth() !== undefined;
}

export interface ShellyBleConnection {
  advertisedName: string;
  rpc: ShellyBleRpc;
  disconnect: () => void;
}

/**
 * The operator closed the browser chooser without a pick. Chrome uses
 * `NotFoundError` both for that ("User cancelled the requestDevice() chooser")
 * and for a missing or switched-off adapter, so the message tells them apart.
 */
export function isChooserCancelled(err: unknown): boolean {
  return err instanceof Error && err.name === 'NotFoundError' && /cancel/i.test(err.message);
}

/** `requestDevice` failed because this computer's Bluetooth is off or missing. */
export function isAdapterUnavailable(err: unknown): boolean {
  return err instanceof Error && err.name === 'NotFoundError' && !isChooserCancelled(err);
}

/** How long the chosen device has to accept the connection and list its RPC service. */
export const LINK_TIMEOUT_MS = 20_000;

/** The newest connection attempt per device: a browser hands out the same `gatt` when a device is chosen again. */
const newestAttempt = new WeakMap<Gatt, symbol>();

async function connectGatt(gatt: Gatt, isAbandoned: () => boolean): Promise<GattServer> {
  const attempt = Symbol('attempt');
  newestAttempt.set(gatt, attempt);
  let server: GattServer;
  try {
    server = await gatt.connect();
  } catch {
    throw new ShellyBleError('linkLost', 'Could not connect to the device over Bluetooth');
  }
  // `disconnect()` does not stop a pending attempt in every browser, so a link that comes up after the deadline is
  // dropped here, unless a newer attempt uses it by now.
  if (isAbandoned() && newestAttempt.get(gatt) === attempt) gatt.disconnect();
  return server;
}

async function openRpcChannel(gatt: Gatt, isAbandoned: () => boolean): Promise<RpcChannel> {
  const server = await connectGatt(gatt, isAbandoned);
  try {
    const service = await server.getPrimaryService(SHELLY_RPC_SERVICE);
    const [data, txControl, rxControl] = await Promise.all([
      service.getCharacteristic(SHELLY_RPC_DATA),
      service.getCharacteristic(SHELLY_RPC_TX_CONTROL),
      service.getCharacteristic(SHELLY_RPC_RX_CONTROL),
    ]);
    return { data, txControl, rxControl };
  } catch {
    throw new ShellyBleError('noRpcService', 'The device does not expose the Shelly RPC Bluetooth service');
  }
}

export async function connectShellyOverBle(bluetooth = getBluetooth()): Promise<ShellyBleConnection> {
  if (!bluetooth) throw new ShellyBleError('unsupported', 'Web Bluetooth is not available');

  // Filters are OR'd: factory-fresh devices advertise the RPC service, but some
  // firmware only puts the name in the advertisement.
  const device = await bluetooth.requestDevice({
    filters: [{ services: [SHELLY_RPC_SERVICE] }, { namePrefix: 'Shelly' }],
    optionalServices: [SHELLY_RPC_SERVICE],
  });

  const gatt = device.gatt;
  if (!gatt) throw new ShellyBleError('noRpcService', 'The selected device does not expose a GATT server');

  let abandoned = false;
  try {
    const channel = await withDeadline(
      LINK_TIMEOUT_MS,
      () => openRpcChannel(gatt, () => abandoned),
      () => new ShellyBleError('timeout', 'The device did not accept the Bluetooth connection in time'),
    );
    return {
      advertisedName: device.name ?? 'Shelly',
      rpc: new ShellyBleRpc(channel),
      disconnect: () => gatt.disconnect(),
    };
  } catch (err) {
    abandoned = true;
    gatt.disconnect();
    throw err;
  }
}
