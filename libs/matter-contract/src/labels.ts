import { z } from 'zod';

/**
 * Matter limits NodeLabel to 32 bytes of UTF-8, not 32 characters: an umlaut takes two bytes. Devices refuse a longer
 * name with CONSTRAINT_ERROR.
 */
export const MAX_NODE_LABEL_BYTES = 32;
const utf8 = new TextEncoder();
/** The length of `text` in UTF-8 bytes, as Matter counts a char_string. Works in the browser and in Node. */
export function utf8Length(text: string): number {
  return utf8.encode(text).length;
}
/** A NodeLabel to write: at most {@link MAX_NODE_LABEL_BYTES} bytes of UTF-8. */
export const nodeLabelSchema = z
  .string()
  .max(MAX_NODE_LABEL_BYTES)
  .refine((label) => utf8Length(label) <= MAX_NODE_LABEL_BYTES, {
    message: `A name has at most ${MAX_NODE_LABEL_BYTES} bytes; umlauts and other non-ASCII letters count as two or more.`,
  });
/** One entry of the Fixed Label or User Label cluster of an endpoint. */
export const endpointLabelSchema = z.strictObject({ label: z.string().max(16), value: z.string().max(16) });
