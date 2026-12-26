// What a person says is the same thing on two devices that call it differently.
import { z } from 'zod';

const key = z.string().min(1).max(200);
const names = z.record(key, key);
const keyMatch = z
  .object({ part: key.optional(), key, arguments: names.optional(), filters: names.optional() })
  .strict();

/** By the key on the replaced device. */
export const MatchesSchema = z
  .object({
    states: z.record(key, keyMatch).optional(),
    actions: z.record(key, keyMatch).optional(),
    events: z.record(key, keyMatch).optional(),
  })
  .strict();

export type KeyMatch = z.output<typeof keyMatch>;
export type Matches = z.output<typeof MatchesSchema>;
export type MatchKind = keyof Matches;
