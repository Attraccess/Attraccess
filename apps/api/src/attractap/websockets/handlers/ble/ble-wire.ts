import {
  PLUGIN_BLE_LIMITS,
  PluginBleError,
  PluginBleErrorCode,
  type PluginBleAdvertisement,
  type PluginBleOperation,
} from '@attraccess/plugins-backend-sdk';

/**
 * Plugin BLE reader protocol, version 1 (ATT-1033/ATT-1036). JSON EVENT messages on the paired reader link (the
 * session transport) only, without the generic ACK. Bytes
 * travel as base64. Every message carries `v`; every request a server-assigned `sessionId` and a per-connection
 * `requestId`.
 */
export const BLE_PROTOCOL_VERSION = 1;

/** The operations a reader must announce in `capabilities.ble.operations`. */
export const BLE_REQUIRED_OPERATIONS = [
  'scan',
  'connect',
  'read',
  'write',
  'writeWithoutResponse',
  'subscribe',
  'unsubscribe',
  'cancel',
] as const;

/** The reader parses each message in one fixed buffer: a BLE request never exceeds this size. */
export const BLE_MAX_SERVER_FRAME_BYTES = 4096;
/**
 * Requests in flight per reader connection, abandoned ones included: a reader cannot grow this without bound. A
 * reader that announces a smaller `maxPendingRequests` gets that.
 */
export const BLE_MAX_PENDING_REQUESTS = 32;
/** Advertisement data is at most 31 bytes per packet (advertisement + scan response). */
const MAX_MANUFACTURER_DATA_BYTES = 62;
/** A legacy advertisement carries one service data field of at most 27 bytes (AD types 0x16/0x20/0x21). */
const MAX_SERVICE_DATA_BYTES = 27;
/** Service data entries are reported per UUID; a legacy advertiser has room for a few. */
const MAX_SERVICE_DATA_ENTRIES = 4;
const MAX_DETAIL_LENGTH = 64;
const SAFE_DETAIL = /^[A-Za-z0-9:._=<>\- ]+$/;

/** What a reader announced in `capabilities.ble`, clamped to what the API supports. */
export interface BleReaderCapability {
  version: number;
  maxMtu: number;
  maxPayloadBytes: number;
  maxNotificationQueue: number;
  maxScanMs: number;
  maxScanResults: number;
  maxAllowlistEntries: number;
  /** GATT requests the reader queues per session; the API keeps at most this many in flight. */
  maxPendingRequests: number;
  /** The firmware reports service data (AD types 0x16/0x20/0x21) and filters on `serviceDataUuids`. */
  serviceData: boolean;
  /** The advertisement watch (`capabilities.ble.watch`), or why the reader has none. */
  watch: BleWatchCapabilityState;
}

/** What a reader announced in `capabilities.ble.watch`, clamped to what the API supports. */
export interface BleWatchCapability {
  version: number;
  /** Filters in one BLE_WATCH_SET. */
  maxFilters: number;
  /** Devices the reader tracks for `changed`/keepalive. */
  maxDevices: number;
  /** Events the reader sends per second at most. */
  maxEventsPerSecond: number;
}

export type BleWatchCapabilityState =
  { supported: true; capability: BleWatchCapability } | { supported: false; detail: string };

/** Advertisement watch protocol version (inside BLE protocol v1). */
export const BLE_WATCH_VERSION = 1;
/** A reader sends at most this many events per BLE_WATCH_EVENT; more are dropped. */
export const BLE_WATCH_MAX_EVENTS_PER_MESSAGE = 8;
/** The API never sends a reader more filters than this, whatever it announces. */
export const BLE_WATCH_MAX_FILTERS = 16;
/** What one reader filter takes (the scan filter limits of the firmware). */
export const BLE_FILTER_MAX_SERVICE_UUIDS = 8;
export const BLE_FILTER_MAX_SERVICE_DATA_UUIDS = 8;
export const BLE_FILTER_MAX_MANUFACTURER_IDS = 8;
export const BLE_FILTER_MAX_NAME_PREFIX_BYTES = 64;

/** `undefined` on the socket: firmware info not received yet. */
export type BleCapabilityState =
  { supported: true; capability: BleReaderCapability } | { supported: false; detail: string };

function boundedInt(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  return Math.min(Math.max(value, min), max);
}

/** Negotiates `capabilities.ble.watch`. Never throws: anything unusable is `unsupported`. */
export function parseBleWatchCapability(raw: unknown): BleWatchCapabilityState {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { supported: false, detail: 'no-watch-capability' };
  }
  const watch = raw as Record<string, unknown>;
  if (watch.version !== BLE_WATCH_VERSION) {
    const version = typeof watch.version === 'number' && Number.isInteger(watch.version) ? watch.version : 'invalid';
    return { supported: false, detail: `watch-version:${version}` };
  }
  return {
    supported: true,
    capability: {
      version: BLE_WATCH_VERSION,
      maxFilters: boundedInt(watch.maxFilters, 1, BLE_WATCH_MAX_FILTERS, 8),
      maxDevices: boundedInt(watch.maxDevices, 1, 256, 32),
      maxEventsPerSecond: boundedInt(watch.maxEventsPerSecond, 1, 100, 20),
    },
  };
}

/** Negotiates `capabilities.ble` from READER_FIRMWARE_INFO. Never throws: anything unusable is `unsupported`. */
export function parseBleCapability(raw: unknown): BleCapabilityState {
  if (raw === undefined || raw === null) return { supported: false, detail: 'no-ble-capability' };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { supported: false, detail: 'no-ble-capability' };
  const ble = raw as Record<string, unknown>;
  if (ble.version !== BLE_PROTOCOL_VERSION) {
    const version = typeof ble.version === 'number' && Number.isInteger(ble.version) ? ble.version : 'invalid';
    return { supported: false, detail: `protocol-version:${version}` };
  }
  const operations = Array.isArray(ble.operations) ? ble.operations : [];
  for (const operation of BLE_REQUIRED_OPERATIONS) {
    if (!operations.includes(operation)) return { supported: false, detail: `missing-operation:${operation}` };
  }
  return {
    supported: true,
    capability: {
      version: BLE_PROTOCOL_VERSION,
      maxMtu: boundedInt(ble.maxMtu, PLUGIN_BLE_LIMITS.mtuMin, PLUGIN_BLE_LIMITS.mtuMax, PLUGIN_BLE_LIMITS.mtuMin),
      maxPayloadBytes: boundedInt(ble.maxPayloadBytes, 20, PLUGIN_BLE_LIMITS.payloadMaxBytes, 20),
      maxNotificationQueue: boundedInt(ble.maxNotificationQueue, 1, 1024, 1),
      maxScanMs: boundedInt(ble.maxScanMs, 1, PLUGIN_BLE_LIMITS.scanMaxMs, PLUGIN_BLE_LIMITS.scanMaxMs),
      maxScanResults: boundedInt(ble.maxScanResults, 1, 32, 32),
      maxAllowlistEntries: boundedInt(ble.maxAllowlistEntries, 1, 64, 16),
      maxPendingRequests: boundedInt(ble.maxPendingRequests, 1, BLE_MAX_PENDING_REQUESTS, BLE_MAX_PENDING_REQUESTS),
      serviceData: ble.serviceData === 1,
      watch: parseBleWatchCapability(ble.watch),
    },
  };
}

/** Wire bitmask of allowed operations per allowlist entry. */
const OPERATION_BITS: Record<PluginBleOperation, number> = {
  read: 1,
  write: 2,
  writeWithoutResponse: 4,
  notify: 8,
  indicate: 16,
};

export function encodeBleOperations(operations: readonly PluginBleOperation[]): number {
  return operations.reduce((bits, operation) => bits | OPERATION_BITS[operation], 0);
}

/** Longest base64 text that can decode to `bytes` bytes. */
export function base64LengthFor(bytes: number): number {
  return Math.ceil(bytes / 3) * 4;
}

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

/** Reader-supplied bytes: decoded, or why not (`malformed`: missing or not base64; `oversized`: above the bound). */
export type BleDecodedBytes = { bytes: Uint8Array } | { error: 'malformed' | 'oversized' };

/**
 * Decodes reader-supplied base64. The length is checked before decoding, so a reader cannot make the API allocate
 * more than `maxBytes`.
 */
export function readBleBytes(value: unknown, maxBytes: number): BleDecodedBytes {
  if (typeof value !== 'string') return { error: 'malformed' };
  if (value.length > base64LengthFor(maxBytes)) return { error: 'oversized' };
  if (value.length % 4 !== 0 || !BASE64.test(value)) return { error: 'malformed' };
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length > maxBytes) return { error: 'oversized' };
  return { bytes: new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.length) };
}

/** `readBleBytes` for callers that only skip what they cannot use: null for anything malformed or too long. */
export function decodeBleBytes(value: unknown, maxBytes: number): Uint8Array | null {
  const decoded = readBleBytes(value, maxBytes);
  return 'bytes' in decoded ? decoded.bytes : null;
}

/** A reader-supplied number for a log line: an integer, or `invalid`. Never the reader's raw text. */
export function loggableInt(value: unknown): string {
  return typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : 'invalid';
}

export function encodeBleBytes(value: Uint8Array): string {
  return Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('base64');
}

const KNOWN_CODES = new Set<string>(Object.values(PluginBleErrorCode));

/** A reader's detail is shown to plugins and logged: only short, plain diagnostic text survives. */
export function safeBleDetail(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length === 0 || value.length > MAX_DETAIL_LENGTH) return undefined;
  return SAFE_DETAIL.test(value) ? value : undefined;
}

/** Maps a reader's `error` object to the plugin taxonomy. Unknown codes become INTERNAL. */
export function bleWireError(raw: unknown, operation: string): PluginBleError {
  const error = (typeof raw === 'object' && raw !== null ? raw : {}) as { code?: unknown; detail?: unknown };
  const code = typeof error.code === 'string' && KNOWN_CODES.has(error.code) ? error.code : 'INTERNAL';
  const detail = safeBleDetail(error.detail) ?? (code === 'INTERNAL' && error.code ? 'unknown-reader-code' : undefined);
  return new PluginBleError(code as PluginBleErrorCode, `The reader reported ${code} for ${operation}`, {
    operation,
    detail,
  });
}

const ADDRESS = /^[0-9A-F]{2}(:[0-9A-F]{2}){5}$/;

/**
 * Validates one advertisement from BLE_SCAN_RESULT. Malformed entries are skipped (null); the plugin service
 * normalizes and filters again.
 */
export function decodeBleAdvertisement(raw: unknown): PluginBleAdvertisement | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.address !== 'string' || !ADDRESS.test(entry.address)) return null;
  if (entry.addressType !== 'public' && entry.addressType !== 'random') return null;
  const serviceUuids = Array.isArray(entry.serviceUuids)
    ? entry.serviceUuids.filter((uuid): uuid is string => typeof uuid === 'string' && uuid.length <= 36).slice(0, 16)
    : [];
  const manufacturerData: PluginBleAdvertisement['manufacturerData'] = [];
  for (const item of Array.isArray(entry.manufacturerData) ? entry.manufacturerData.slice(0, 8) : []) {
    const record = (item ?? {}) as { companyId?: unknown; data?: unknown };
    const data = decodeBleBytes(record.data, MAX_MANUFACTURER_DATA_BYTES);
    if (typeof record.companyId !== 'number' || !data) continue;
    manufacturerData.push({ companyId: record.companyId, data });
  }
  const serviceData: PluginBleAdvertisement['serviceData'] = [];
  for (const item of Array.isArray(entry.serviceData) ? entry.serviceData.slice(0, MAX_SERVICE_DATA_ENTRIES) : []) {
    const record = (item ?? {}) as { uuid?: unknown; data?: unknown };
    if (typeof record.uuid !== 'string' || record.uuid.length === 0 || record.uuid.length > 36) continue;
    const data = decodeBleBytes(record.data, MAX_SERVICE_DATA_BYTES);
    if (!data) continue;
    serviceData.push({ uuid: record.uuid.toLowerCase(), data });
  }
  const advertisement: PluginBleAdvertisement = {
    address: entry.address,
    addressType: entry.addressType,
    serviceUuids,
    manufacturerData,
    serviceData,
  };
  if (typeof entry.rssi === 'number' && Number.isInteger(entry.rssi)) advertisement.rssi = entry.rssi;
  if (typeof entry.name === 'string' && entry.name.length <= 64) advertisement.name = entry.name;
  return advertisement;
}
