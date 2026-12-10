import type { PluginBleAdvertisement, PluginBleProfileDefinition } from '@attraccess/plugins-backend-sdk';
import {
  BTP_CLIENT_WINDOW,
  MATTER_BLE,
  MAX_BTP_INDICATION_BYTES,
  MAX_BTP_SEGMENT_BYTES,
  MAX_C3_BYTES,
} from '@attraccess/matter-contract';

/** Bluetooth commissioning sessions can run up to the commissioning deadline (5 min) plus margin. */
export const MATTER_BLE_SESSION_MS = 10 * 60_000;
/**
 * The sidecar offers the device a BTP receive window of `BTP_CLIENT_WINDOW` segments; the reader's indication queue
 * holds twice that, so a full window never overflows it while the plugin drains it.
 */
export const MATTER_BLE_NOTIFICATION_QUEUE = 2 * BTP_CLIENT_WINDOW;

/**
 * The Matter commissioning profile: the BTP characteristics of service FFF6 and nothing else. C1 is a write with
 * response (BTP requires it), C2 is indicated by the device, C3 is the optional additional commissioning data. The
 * advertisement carries FFF6 as service data, so the filter matches it there.
 */
export const MATTER_BLE_PROFILE: PluginBleProfileDefinition = {
  id: 'matter-commissioning',
  advertisement: { serviceDataUuids: [MATTER_BLE.serviceUuid] },
  services: [
    {
      uuid: MATTER_BLE.serviceUuid,
      characteristics: [
        { key: 'c1', uuid: MATTER_BLE.c1, operations: ['write'], maxWriteBytes: MAX_BTP_SEGMENT_BYTES },
        { key: 'c2', uuid: MATTER_BLE.c2, operations: ['indicate'], maxNotificationBytes: MAX_BTP_INDICATION_BYTES },
        { key: 'c3', uuid: MATTER_BLE.c3, operations: ['read'], maxReadBytes: MAX_C3_BYTES },
      ],
    },
  ],
  limits: { maxSessionMs: MATTER_BLE_SESSION_MS, maxNotificationQueue: MATTER_BLE_NOTIFICATION_QUEUE },
};

/** A Matter commissionable advertisement as the reader scan saw it. */
export type MatterBleDevice = {
  address: string;
  addressType: 'public' | 'random';
  rssi?: number;
  name?: string;
  discriminator?: number;
  vendorId?: number;
  productId?: number;
};

const SERVICE_UUID = MATTER_BLE.serviceUuid;

/**
 * Parses Matter's commissionable service data (Matter Core § 5.4.2.5.6): opcode 0, 12-bit discriminator, vendor and
 * product id, all little-endian. Returns null when the advertisement carries no usable Matter service data.
 */
export function parseCommissionableServiceData(data: Uint8Array): {
  discriminator: number;
  vendorId: number;
  productId: number;
} | null {
  if (data.byteLength < 7) return null;
  if (data[0] !== 0x00) return null;
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  return {
    discriminator: view.getUint16(1, true) & 0x0fff,
    vendorId: view.getUint16(3, true),
    productId: view.getUint16(5, true),
  };
}

/** The device of one scan result when it advertises FFF6 service data; null for anything else. */
export function matterDeviceOf(advertisement: PluginBleAdvertisement): MatterBleDevice | null {
  const entry = advertisement.serviceData.find(({ uuid }) => uuid === SERVICE_UUID);
  if (!entry) return null;
  const parsed = parseCommissionableServiceData(entry.data);
  if (!parsed) return null;
  return {
    address: advertisement.address,
    addressType: advertisement.addressType,
    ...(advertisement.rssi === undefined ? {} : { rssi: advertisement.rssi }),
    ...(advertisement.name === undefined ? {} : { name: advertisement.name }),
    ...parsed,
  };
}
