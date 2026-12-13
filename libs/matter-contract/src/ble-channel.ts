// The BLE carrier channel of a Bluetooth commissioning. The sidecar runs Matter's Bluetooth transport protocol (BTP),
// PASE and the whole commissioning; the plugin only moves GATT bytes between the sidecar and a carrier (the admin's
// browser or an Attractap reader). The plugin connects to `BLE_CHANNEL_PATH` with the same token and release headers as
// the event stream, attaches one commissioning session, and answers the sidecar's GATT requests until the session
// ends. A dedicated socket per session: closing it is the carrier's loss, and it never shares a queue with the event
// stream. Only BTP bytes travel here; they are PASE-encrypted from the first Matter message on.
import { z } from 'zod';
import { WIRE_VERSION } from './constants';
import { errorEnvelopeSchema } from './errors';
import { carrierReasonSchema } from './bluetooth';
import { uuidSchema } from './primitives';

export const BLE_CHANNEL_PATH = '/v1/commissioning/ble';

/** Service and characteristics of Matter's BLE transport (Matter Core § 4.19). */
export const MATTER_BLE = {
  serviceUuid: '0000fff6-0000-1000-8000-00805f9b34fb',
  /** Written by the commissioner, with response. */
  c1: '18ee2ef5-263d-4559-959f-4f9c429f9d11',
  /** Indicated by the device. */
  c2: '18ee2ef5-263d-4559-959f-4f9c429f9d12',
  /** Optional read: additional commissioning data. */
  c3: '64630238-8772-45f2-b87d-748a83218f04',
} as const;

/** The largest BTP segment (ATT MTU 247 minus the 3-byte header). */
export const MAX_BTP_SEGMENT_BYTES = 244;
/**
 * The BTP receive window the sidecar offers as a central: how many segments the device may send before it waits for an
 * acknowledgement. A carrier that queues indications must hold more than this.
 */
export const BTP_CLIENT_WINDOW = 8;
/** The largest C3 value read. */
export const MAX_C3_BYTES = 512;
/** One message on the channel. Holds one GATT value (at most 512 bytes, base64) and its envelope. */
export const MAX_BLE_CHANNEL_MESSAGE_BYTES = 4 * 1024;
/** How long the sidecar waits for the plugin to attach a carrier to a Bluetooth session it started. */
export const BLE_ATTACH_TIMEOUT_MS = 30_000;
/** How long the sidecar waits for the carrier to answer one GATT request (a connect takes longest). */
export const BLE_REQUEST_TIMEOUT_MS = 45_000;

/** The number of bytes a padded base64 string decodes to. */
const decodedLength = (value: string) =>
  (value.length / 4) * 3 - (value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0);

/** Padded base64 of `minBytes..maxBytes` bytes. The bound is on the bytes: 245 bytes take as many characters as 244. */
const base64 = (maxBytes: number, minBytes = 0) =>
  z
    .string()
    .max(Math.ceil(maxBytes / 3) * 4)
    .regex(/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/)
    .refine((value) => decodedLength(value) >= minBytes && decodedLength(value) <= maxBytes, {
      message: `must be ${minBytes}..${maxBytes} bytes`,
    });

/** The smallest BTP segment: a keep-alive (flags and sequence number). */
const MIN_BTP_SEGMENT_BYTES = 2;

/** A BTP segment the commissioner writes to C1. */
export const btpSegmentSchema = base64(MAX_BTP_SEGMENT_BYTES, MIN_BTP_SEGMENT_BYTES);
/**
 * The largest C2 indication accepted: matter.js tolerates segments up to 3 bytes over the agreed size, because some
 * devices send them (`BtpSessionHandler.handleIncomingBleData`).
 */
export const MAX_BTP_INDICATION_BYTES = MAX_BTP_SEGMENT_BYTES + 3;
/** A BTP segment the device indicates on C2. */
export const btpIndicationSchema = base64(MAX_BTP_INDICATION_BYTES, MIN_BTP_SEGMENT_BYTES);
const requestIdSchema = z
  .int()
  .min(1)
  .max(2 ** 31 - 1);

/** GATT requests the sidecar sends the carrier. Exactly the operations Matter commissioning needs. */
export const gattRequestSchema = z.discriminatedUnion('op', [
  /**
   * Connect and discover service FFF6. Answered with `connected`. C2 indications are subscribed right after the first
   * write (the BTP handshake request), as a device ignores an earlier subscription.
   */
  z.strictObject({ op: z.literal('connect') }),
  /** Write one BTP segment to C1, with response. */
  z.strictObject({ op: z.literal('write'), value: btpSegmentSchema }),
  /** Read C3. */
  z.strictObject({ op: z.literal('read') }),
  /** Unsubscribe and disconnect. Answered once the link is down. */
  z.strictObject({ op: z.literal('disconnect') }),
]);
export type GattRequest = z.infer<typeof gattRequestSchema>;

/** Plugin to sidecar. */
export const bleClientMessageSchema = z.discriminatedUnion('type', [
  /** The first message: carry the GATT traffic of this Bluetooth commissioning session. */
  z.strictObject({ type: z.literal('attach'), wireVersion: z.literal(WIRE_VERSION), sessionId: uuidSchema }),
  /** The answer to a `connect`: the link is up. `mtu` is the negotiated ATT MTU. */
  z.strictObject({ type: z.literal('connected'), id: requestIdSchema, mtu: z.int().min(23).max(517) }),
  /** The answer to a `write` or `disconnect` (no value) or a `read` (the C3 value). */
  z.strictObject({ type: z.literal('done'), id: requestIdSchema, value: base64(MAX_C3_BYTES).optional() }),
  /** The request failed. `reason` is a cause only, never data. */
  z.strictObject({ type: z.literal('failed'), id: requestIdSchema, reason: carrierReasonSchema }),
  /** One C2 indication, in arrival order. */
  z.strictObject({ type: z.literal('indication'), value: btpIndicationSchema }),
  /** The carrier lost the link (or its browser) on its own; the session ends. */
  z.strictObject({ type: z.literal('lost'), reason: carrierReasonSchema }),
]);
export type BleClientMessage = z.infer<typeof bleClientMessageSchema>;

/** Sidecar to plugin. */
export const bleServerMessageSchema = z.discriminatedUnion('type', [
  /** The carrier is attached; GATT requests follow. */
  z.strictObject({ type: z.literal('attached'), sessionId: uuidSchema }),
  z.strictObject({ type: z.literal('request'), id: requestIdSchema, request: gattRequestSchema }),
  /** The session no longer needs the carrier (it ended, or the device left Bluetooth for Wi-Fi); the channel closes. */
  z.strictObject({ type: z.literal('release') }),
  /** The attach was refused; the sidecar closes the channel. */
  z.strictObject({ type: z.literal('error'), ...errorEnvelopeSchema.shape }),
]);
export type BleServerMessage = z.infer<typeof bleServerMessageSchema>;

/** Base64 of GATT bytes on the channel. */
export function encodeGattValue(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
export function decodeGattValue(value: string): Uint8Array {
  return Uint8Array.from(atob(value), (char) => char.charCodeAt(0));
}
