// What a person says is the same thing on two devices that call it differently.
import { z } from 'zod';

const key = z.string().min(1).max(200);
/** No two of them may become the same one. */
const names = z.record(key, key).refine((record) => new Set(Object.values(record)).size === Object.keys(record).length);
const keyMatch = z
  .object({ part: key.optional(), key, arguments: names.optional(), filters: names.optional() })
  .strict();

/** By the key on the replaced device. Null: nothing on the other device stands for it, so its flows stay. */
export const MatchesSchema = z
  .object({
    states: z.record(key, keyMatch.nullable()).optional(),
    actions: z.record(key, keyMatch.nullable()).optional(),
    events: z.record(key, keyMatch.nullable()).optional(),
  })
  .strict();

export type KeyMatch = z.output<typeof keyMatch>;
export type Matches = z.output<typeof MatchesSchema>;
export type MatchKind = keyof Matches;
