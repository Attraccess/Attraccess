// The Bluetooth half of the commissioning REST API (ATT-1008): the readers, a reader scan and the upstream calls of the
// browser relay. Only GATT bytes (base64) and causes travel here; the Wi-Fi credentials go in the start request alone.
import type { BleCarrier } from '@attraccess/matter-contract';
import { matterRequest } from '../../matterApi';

export type { BleCarrier };

/** Why a carrier could not reach or lost the device (the contract's `carrierReasonSchema`; constantsParity.spec). */
export const CARRIER_REASONS = [
  'reader_busy',
  'reader_offline',
  'reader_firmware',
  'reader_access_denied',
  'out_of_range',
  'endpoint_conflict',
  'disconnected',
  'browser_gone',
  'browser_failed',
  'carrier_error',
] as const;
export type CarrierReason = (typeof CARRIER_REASONS)[number];

export interface BleReaderView {
  readerId: number;
  name: string;
  available: boolean;
}

/** A Matter device a reader scan found: the fields of its FFF6 service data. */
export interface ReaderScanDevice {
  address: string;
  addressType: 'public' | 'random';
  rssi?: number;
  name?: string;
  discriminator: number;
  vendorId: number;
  productId: number;
}

/** What the start request carries for Bluetooth. `wifi` is a secret: memory only, this one request. */
export interface BluetoothStartRequest {
  carrier: BleCarrier;
  readerId?: number;
  device: {
    address?: string;
    addressType?: 'public' | 'random';
    discriminator?: number;
    vendorId?: number;
    productId?: number;
  };
  wifi: { ssid: string; passphrase: string };
}

/** Requests the sidecar sends down the relay topic, one GATT operation each. */
export type RelayDownstream =
  | { type: 'hello' }
  | { type: 'release' }
  | {
      type: 'request';
      id: number;
      request: { op: 'connect' } | { op: 'write'; value: string } | { op: 'read' } | { op: 'disconnect' };
    };

export type RelayAnswer =
  | { type: 'result'; id: number; mtu?: number; value?: string }
  | { type: 'failed'; id: number; reason: CarrierReason }
  | { type: 'indication'; value: string }
  | { type: 'lost'; reason: CarrierReason };

const base = '/commissioning/bluetooth';
const relay = (relayId: string) => `${base}/relays/${encodeURIComponent(relayId)}`;

/**
 * Whether the host can carry Bluetooth and the readers open for plugins. `readersError` is the cause (a scan error
 * code, e.g. `carrier_reader_offline`) when the host can but its reader list could not be read: the readers are then
 * empty, and this browser may still carry the link.
 */
export interface BleReadersView {
  available: boolean;
  readers: BleReaderView[];
  readersError?: string;
}

export const listBleReaders = () => matterRequest<BleReadersView>('GET', `${base}/readers`);
export const scanBleReader = (readerId: number) =>
  matterRequest<{ devices: ReaderScanDevice[] }>('POST', `${base}/scan`, { readerId });
export const relayReady = (relayId: string) => matterRequest<null>('POST', `${relay(relayId)}/ready`, {});
export const relayHeartbeat = (relayId: string) => matterRequest<null>('POST', `${relay(relayId)}/heartbeat`, {});
export const relayAnswer = (relayId: string, answer: RelayAnswer, signal?: AbortSignal) =>
  matterRequest<null>('POST', `${relay(relayId)}/answers`, answer, { signal });
