import {
  MAX_NODE_LABEL_BYTES,
  SHARE_WINDOW_MAX_SEC,
  SHARE_WINDOW_MIN_SEC,
  utf8Length,
} from '@attraccess/matter-contract';
import { z } from 'zod';

/**
 * The same shapes the sidecar accepts: 11 or 21 digits, or a `MT:` QR payload. The browser strips spaces and hyphens
 * from a manual code; a value that does not match is refused without being echoed.
 */
export const startSchema = z.strictObject({
  setupCode: z.string().regex(/^[0-9]{11}$|^[0-9]{21}$|^MT:[A-Z0-9.-]{10,512}$/, 'must be a Matter setup code'),
  attestationOverride: z.strictObject({ confirmed: z.literal(true) }).optional(),
});
export type StartInput = z.infer<typeof startSchema>;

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
