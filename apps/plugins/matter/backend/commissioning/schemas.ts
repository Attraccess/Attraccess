import {
  carrierReasonSchema,
  MAX_BTP_INDICATION_BYTES,
  MAX_C3_BYTES,
  MAX_NODE_LABEL_BYTES,
  SHARE_WINDOW_MAX_SEC,
  SHARE_WINDOW_MIN_SEC,
  utf8Length,
  wifiCredentialsSchema,
} from '@attraccess/matter-contract';
import { z } from 'zod';

/**
 * The chosen Bluetooth device, as the plugin knows it: the reader path needs its address, the browser path only what
 * the chooser could tell. The sidecar gets the advertisement fields alone (discriminator, vendor, product).
 */
export const bluetoothDeviceSchema = z.strictObject({
  /** `XX:XX:XX:XX:XX:XX`, from a reader scan. */
  address: z
    .string()
    .regex(/^([0-9A-Fa-f]{2}:){5}[0-9A-Fa-f]{2}$/, 'must be a Bluetooth address')
    .optional(),
  addressType: z.enum(['public', 'random']).optional(),
  /** The 12-bit discriminator the carrier saw. */
  discriminator: z.int().min(0).max(0xfff).optional(),
  vendorId: z.int().min(0).max(0xffff).optional(),
  productId: z.int().min(0).max(0xffff).optional(),
  rssi: z.int().min(-127).max(20).optional(),
});
export type BluetoothDeviceInput = z.infer<typeof bluetoothDeviceSchema>;

/** Commission over Bluetooth instead of the IP network. Holds the Wi-Fi credentials: a secret. */
export const bluetoothStartSchema = z
  .strictObject({
    carrier: z.enum(['browser', 'reader']),
    /** The Attractap reader or BLE Bridge that carries the link; required for `reader`. */
    readerId: z.int().min(1).optional(),
    device: bluetoothDeviceSchema,
    /** Session-only: kept in memory for this attempt, sent inside the PASE session, never stored or logged. */
    wifi: wifiCredentialsSchema,
  })
  .superRefine((value, context) => {
    if (value.carrier !== 'reader') return;
    if (value.readerId === undefined) {
      context.addIssue({ code: 'custom', path: ['readerId'], message: 'is required for the reader carrier' });
    }
    if (value.device.address === undefined || value.device.addressType === undefined) {
      context.addIssue({
        code: 'custom',
        path: ['device'],
        message: 'needs the address and address type of the reader scan',
      });
    }
  });
export type BluetoothStartInput = z.infer<typeof bluetoothStartSchema>;

/**
 * The same shapes the sidecar accepts: 11 or 21 digits, or a `MT:` QR payload. The browser strips spaces and hyphens
 * from a manual code; a value that does not match is refused without being echoed.
 */
export const startSchema = z.strictObject({
  setupCode: z.string().regex(/^[0-9]{11}$|^[0-9]{21}$|^MT:[A-Z0-9.-]{10,512}$/, 'must be a Matter setup code'),
  attestationOverride: z.strictObject({ confirmed: z.literal(true) }).optional(),
  bluetooth: bluetoothStartSchema.optional(),
});
export type StartInput = z.infer<typeof startSchema>;

/** Scanning is bounded by the BLE transport (15 s); one reader at a time. */
export const scanSchema = z.strictObject({ readerId: z.int().min(1) });
export type ScanInput = z.infer<typeof scanSchema>;

export const relayIdSchema = z.uuid();

/** The length of `bytes` bytes in padded base64. */
export const base64Length = (bytes: number) => Math.ceil(bytes / 3) * 4;

/**
 * The cause the browser reports. A cause it does not know (a newer or older page) becomes `browser_failed` instead of a
 * 400: refusing the answer would leave the sidecar's request open until it times out, with a vaguer cause.
 */
const relayReasonSchema = z
  .string()
  .max(64)
  .transform((value) => {
    const parsed = carrierReasonSchema.safeParse(value);
    return parsed.success ? parsed.data : 'browser_failed';
  });

/**
 * What the browser answers on a relay request. Only GATT bytes and a cause travel: never the Wi-Fi credentials, a
 * setup code or a fabric credential.
 */
export const relayAnswerSchema = z.discriminatedUnion('type', [
  /** A `connect` answers with the ATT MTU, a `read` with the C3 value (base64, at most `MAX_C3_BYTES`). */
  z.strictObject({
    type: z.literal('result'),
    id: z.int().min(1),
    mtu: z.int().min(23).max(517).optional(),
    value: z.base64().max(base64Length(MAX_C3_BYTES)).optional(),
  }),
  z.strictObject({ type: z.literal('failed'), id: z.int().min(1), reason: relayReasonSchema }),
  /** One BTP segment from C2 (base64, at most `MAX_BTP_INDICATION_BYTES`). */
  z.strictObject({
    type: z.literal('indication'),
    value: z.base64().min(4).max(base64Length(MAX_BTP_INDICATION_BYTES)),
  }),
  z.strictObject({ type: z.literal('lost'), reason: relayReasonSchema }),
]);
export type RelayAnswer = z.infer<typeof relayAnswerSchema>;

/** A device's NodeLabel: Matter counts its limit in UTF-8 bytes, so an umlaut takes two. */
const label = z
  .string()
  .trim()
  .min(1)
  .refine((value) => utf8Length(value) <= MAX_NODE_LABEL_BYTES, {
    message: `must be at most ${MAX_NODE_LABEL_BYTES} bytes (umlauts and other non-ASCII letters count as two or more)`,
  });

/** The naming step writes these as the devices' own NodeLabels; endpoint 0 is the device itself. */
export const finishSchema = z.strictObject({
  label: label.optional(),
  endpoints: z
    .array(z.strictObject({ endpointId: z.int().min(1).max(65_534), label }))
    .max(256)
    .optional(),
});
export type FinishInput = z.infer<typeof finishSchema>;

export const removeSchema = z.strictObject({ mode: z.enum(['normal', 'force']), confirm: z.literal(true) });
export type RemoveInput = z.infer<typeof removeSchema>;

export const shareSchema = z.strictObject({
  timeoutSec: z.int().min(SHARE_WINDOW_MIN_SEC).max(SHARE_WINDOW_MAX_SEC).optional(),
});
export type ShareInput = z.infer<typeof shareSchema>;
