import { z } from 'zod';
import { utf8Length } from './labels';

/**
 * Bluetooth commissioning of Matter devices (ATT-1008): the carrier that moves the GATT bytes, the chosen device and
 * the Wi-Fi credentials that reach the device only inside the PASE session.
 */

export const MAX_WIFI_SSID_BYTES = 32;
export const MAX_WIFI_PASSPHRASE_BYTES = 64;
/** A WPA passphrase has 8..63 bytes; 64 bytes are only ever the raw key as hex digits. */
const MIN_WPA_PASSPHRASE_BYTES = 8;
const MAX_WPA_PASSPHRASE_BYTES = 63;
const RAW_KEY = /^[0-9A-Fa-f]{64}$/;

/** An open network (empty), a WPA passphrase of 8..63 bytes of UTF-8, or the 256-bit key as 64 hex digits. */
function isWifiPassphrase(value: string): boolean {
  if (value === '' || RAW_KEY.test(value)) return true;
  const bytes = utf8Length(value);
  return bytes >= MIN_WPA_PASSPHRASE_BYTES && bytes <= MAX_WPA_PASSPHRASE_BYTES;
}

/** Who moves the GATT bytes of a Bluetooth commissioning: the admin's browser (Web Bluetooth) or an Attractap reader. */
export const bleCarrierSchema = z.enum(['browser', 'reader']);
export type BleCarrier = z.infer<typeof bleCarrierSchema>;

/**
 * Why a Bluetooth carrier could not reach the device or lost it. A cause, never data: the plugin shows each as its own
 * actionable message.
 */
export const carrierReasonSchema = z.enum([
  /** The reader runs another BLE job (`READER_BUSY`). */
  'reader_busy',
  'reader_offline',
  /** The reader's firmware cannot report BLE service data (`READER_UNSUPPORTED`, `no-service-data`). */
  'reader_firmware',
  /** The reader is no longer open for plugins (`READER_ACCESS_DENIED`, `reader-access-revoked`). */
  'reader_access_denied',
  /** The device was not found or the connection failed: out of range (`DEVICE_NOT_FOUND`, `CONNECTION_FAILED`). */
  'out_of_range',
  /** Another plugin owns the device's address on that reader (`ENDPOINT_CONFLICT`). */
  'endpoint_conflict',
  /** The device disconnected. */
  'disconnected',
  /** The browser carrying the link went away: tab closed, page refreshed, logout or missed heartbeats. */
  'browser_gone',
  /** The browser could not open the GATT connection or the Matter service. */
  'browser_failed',
  /** Any other carrier failure. */
  'carrier_error',
]);
export type CarrierReason = z.infer<typeof carrierReasonSchema>;

/**
 * Wi-Fi credentials for one Bluetooth commissioning. Secrets: they appear only in the request that starts the session,
 * live in the sidecar's memory for that session and reach the device only inside the PASE session. Never in a
 * response, event, error or log. An empty passphrase is an open network.
 */
export const wifiCredentialsSchema = z.strictObject({
  /** 1..32 bytes of UTF-8, as 802.11 allows. */
  ssid: z
    .string()
    .min(1)
    .refine((value) => utf8Length(value) <= MAX_WIFI_SSID_BYTES, {
      message: `must be at most ${MAX_WIFI_SSID_BYTES} bytes`,
    }),
  /**
   * WPA passphrase (8..63 bytes of UTF-8: characters, for ASCII) or 64 hex digits; empty for an open network. Counted
   * in bytes because that is what reaches the device.
   */
  passphrase: z
    .string()
    .max(MAX_WIFI_PASSPHRASE_BYTES)
    .refine(isWifiPassphrase, {
      message: `must be empty, ${MIN_WPA_PASSPHRASE_BYTES}..${MAX_WPA_PASSPHRASE_BYTES} bytes, or ${MAX_WIFI_PASSPHRASE_BYTES} hex digits`,
    }),
});
export type WifiCredentials = z.infer<typeof wifiCredentialsSchema>;

/**
 * What the carrier saw of the chosen device: the fields of its Matter commissionable advertisement (service data of
 * service FFF6). Absent fields are unknown (a browser chooser shows no advertisement data).
 */
export const bleDeviceSchema = z.strictObject({
  /** The 12-bit discriminator. */
  discriminator: z.int().min(0).max(0xfff).optional(),
  vendorId: z.int().min(0).max(0xffff).optional(),
  productId: z.int().min(0).max(0xffff).optional(),
});
export type BleDevice = z.infer<typeof bleDeviceSchema>;

/** Commissioning over Bluetooth: the plugin attaches the carrier on the BLE channel (`BLE_CHANNEL_PATH`). */
export const bluetoothCommissioningSchema = z.strictObject({
  carrier: bleCarrierSchema,
  device: bleDeviceSchema,
  wifi: wifiCredentialsSchema,
});
export type BluetoothCommissioning = z.infer<typeof bluetoothCommissioningSchema>;
