import { z } from 'zod';

const urlOrNull = z.string().min(1).max(2_048).nullable();
const versionText = z.string().min(1).max(100);

export const registerRequestSchema = z.strictObject({
  url: urlOrNull,
  version: versionText,
  protocolVersion: z.number().int().positive(),
});
export type RegisterRequest = z.infer<typeof registerRequestSchema>;

export const registerResponseSchema = z.strictObject({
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
  z.strictObject({ changed: z.literal(false) }),
  z.strictObject({ changed: z.literal(true), keyList: z.string().min(1).max(500_000) }),
]);
export type SyncResponse = z.infer<typeof syncResponseSchema>;

export const telemetryResponseSchema = z.strictObject({
  status: z.enum(['received', 'already-received']),
});
export type TelemetryResponse = z.infer<typeof telemetryResponseSchema>;
