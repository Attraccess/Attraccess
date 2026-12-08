import type { PluginBleAddressType, PluginBleContext, PluginBleErrorCode } from './plugin-ble';
import type { FakeBleOpenWatch, FakeBleWatchAdvertisement } from './plugin-ble-fake-watch';

/** The control surface of the SDK fake (`createFakeBleHost`) and what it records. */
export type FakeBleOperation = 'scan' | 'connect' | 'disconnect' | 'read' | 'write' | 'subscribe' | 'unsubscribe';

export interface FakeBleCharacteristic {
  /** Current value returned by reads (and updated by writes without an `onWrite`). */
  value?: Uint8Array;
  onRead?: () => Uint8Array | Promise<Uint8Array>;
  onWrite?: (value: Uint8Array, options: { withoutResponse: boolean }) => void | Promise<void>;
  /** Answers only after this many ms of fake time. Use it to provoke timeouts. */
  delayMs?: number;
}

export interface FakeBlePeripheral {
  readerId?: number;
  readerIds?: number[];
  address: string;
  addressType: PluginBleAddressType;
  advertisement: {
    name?: string;
    rssi?: number;
    serviceUuids?: string[];
    manufacturerData?: Array<{ companyId: number; data: Uint8Array }>;
    /** Service data per UUID (any accepted form). */
    serviceData?: Array<{ uuid: string; data: Uint8Array }>;
  };
  /** Keyed by characteristic UUID (any accepted form). */
  characteristics?: Record<string, FakeBleCharacteristic>;
}

export interface FakeBleReaderInput {
  readerId: number;
  name: string;
  /** Default false, like production. */
  allowPluginBle?: boolean;
  /** Default true. */
  available?: boolean;
}

/** One validated primitive that reached the (fake) transport. */
export interface FakeBleTranscriptEntry {
  op: FakeBleOperation;
  readerId: number;
  address?: string;
  addressType?: PluginBleAddressType;
  serviceUuid?: string;
  characteristicUuid?: string;
  bytes?: Uint8Array;
  withoutResponse?: boolean;
  durationMs?: number;
  indicate?: boolean;
}

export interface FakeBleOpenSession {
  id: string;
  pluginId: string;
  endpointId: string;
  readerId: number;
  address: string;
}

export interface FakeBleHostOptions {
  /** Default true. Use false to simulate calls before the host finished bootstrapping (`NOT_READY`). */
  ready?: boolean;
  /** Wall-clock start of the fake clock (ms since 1970). Default 2026-01-01T00:00:00Z. */
  startTime?: number;
  /** ATT MTU every new connection negotiates, clamped to 23..517. Default 247. */
  mtu?: number;
}

/** The MTU the fake negotiates unless a test sets another one. */
export const FAKE_BLE_DEFAULT_MTU = 247;

export interface FakeBleHost {
  contextFor(pluginId: string): PluginBleContext;
  addReader(reader: FakeBleReaderInput): void;
  removeReader(readerId: number): Promise<void>;
  setReaderAccess(readerId: number, allowed: boolean): Promise<void>;
  setReaderAvailable(readerId: number, available: boolean): void;
  /** `false` simulates reader firmware without plugin BLE support (`READER_UNSUPPORTED` with `detail`). */
  setReaderSupported(readerId: number, supported: boolean, detail?: string): void;
  /** `false` simulates reader firmware without the advertisement watch (`unsupported`, default `no-watch-capability`). */
  setReaderWatchSupported(readerId: number, supported: boolean, detail?: string): void;
  /**
   * `false` simulates reader firmware without service data support: it reports no `serviceData`, and profiles that
   * filter on `serviceDataUuids` get `READER_UNSUPPORTED` (scan) or `unsupported` (watch), detail `no-service-data`.
   */
  setReaderServiceDataSupported(readerId: number, supported: boolean): void;
  /**
   * The reader sees an advertisement: watches whose profile matches get an event. `changed` defaults to whether the
   * payload (not the RSSI) differs from the last one the reader reported for the address. Resolves once delivered.
   */
  advertise(readerId: number, advertisement: FakeBleWatchAdvertisement, options?: { changed?: boolean }): Promise<void>;
  /** `false` simulates a host without a transport driver (`TRANSPORT_UNAVAILABLE`). */
  setTransportAvailable(available: boolean): void;
  setReady(ready: boolean): void;
  addPeripheral(peripheral: FakeBlePeripheral): void;
  notify(address: string, uuid: string, bytes: Uint8Array): void;
  /** The peripheral drops the link: sessions to it close with `disconnected`. */
  disconnect(address: string): Promise<void>;
  /** ATT MTU for connections opened from now on, clamped to 23..517. */
  setMtu(mtu: number): void;
  /** Makes the next occurrence of `op` fail with `code`. */
  failNext(op: FakeBleOperation, code: PluginBleErrorCode, options?: { detail?: string }): void;
  advance(ms: number): Promise<void>;
  /** Simulates the plugin module being destroyed: closes its sessions and watches with `shutdown`. */
  shutdownPlugin(pluginId: string): Promise<void>;
  /** Simulates uninstalling the plugin with its data deleted: closes its sessions and watches and deletes its endpoints. */
  uninstallPlugin(pluginId: string): Promise<void>;
  readonly transcript: FakeBleTranscriptEntry[];
  openSessions(): FakeBleOpenSession[];
  openWatches(): FakeBleOpenWatch[];
}

