import { matterId64Schema, MAX_NODE_LABEL_BYTES, utf8Length } from '@attraccess/matter-contract';
import { z } from 'zod';

export const nodeIdParamSchema = matterId64Schema;
export const endpointIdParamSchema = z
  .string()
  .regex(/^(0|[1-9][0-9]{0,4})$/)
  .transform(Number)
  .pipe(z.number().int().max(65_534));
export const labelSchema = z.strictObject({
  endpointId: z.int().min(0).max(65_534).default(0),
  label: z
    .string()
    .trim()
    .refine((label) => utf8Length(label) <= MAX_NODE_LABEL_BYTES, {
      message: `must be at most ${MAX_NODE_LABEL_BYTES} bytes (umlauts and other non-ASCII letters count as two or more)`,
    }),
});
export type LabelInput = z.infer<typeof labelSchema>;
