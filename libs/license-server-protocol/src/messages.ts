import { z } from 'zod';

// Requests are strict: an instance sends exactly these fields. Responses are not: a newer server may add fields, and
// every deployed instance must keep working, so unknown fields of an answer are dropped instead of refused.

const urlOrNull = z.string().min(1).max(2_048).nullable();
const versionText = z.string().min(1).max(100);

export const registerRequestSchema = z.strictObject({
  url: urlOrNull,
  version: versionText,
  protocolVersion: z.number().int().positive(),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const registerResponseSchema = z.object({
  instanceId: z.string().min(1).max(100),
  instanceSecret: z.string().min(16).max(500),
});
export type RegisterResponse = z.infer<typeof registerResponseSchema>;

export const syncRequestSchema = z.strictObject({
  url: urlOrNull,
  version: versionText,
  /** 0 when the instance has no managed key list yet. */
  knownKeyListVersion: z.number().int().min(0),
});
export type SyncRequest = z.infer<typeof syncRequestSchema>;

/** `keyList` is the signed token of {@link signKeyList}. */
export const syncResponseSchema = z.discriminatedUnion('changed', [
  z.object({ changed: z.literal(false) }),
  z.object({ changed: z.literal(true), keyList: z.string().min(1).max(500_000) }),
]);
export type SyncResponse = z.infer<typeof syncResponseSchema>;

export const telemetryResponseSchema = z.object({
  status: z.enum(['received', 'already-received']),
});
export type TelemetryResponse = z.infer<typeof telemetryResponseSchema>;
