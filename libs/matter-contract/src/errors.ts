import { z } from 'zod';
import { FEATURE_FAMILIES } from './constants';
import { uuidSchema } from './primitives';

export const ERROR_STATUS = {
  validation_failed: 400,
  unauthorized: 401,
  forbidden_origin: 403,
  insecure_transport: 403,
  not_found: 404,
  method_not_allowed: 405,
  incompatible_release: 409,
  fabric_exists: 409,
  fabric_absent: 409,
  label_not_writable: 409,
  /** The device answered the NodeLabel write with an error status: it refused this name. */
  label_rejected: 409,
  /** Another plugin instance holds the storage channel. */
  storage_owned: 409,
  busy: 409,
  already_commissioned: 409,
  device_unreachable: 409,
  attestation_override_disabled: 403,
  payload_too_large: 413,
  unsupported_wire_version: 426,
  internal_error: 500,
  unsupported_capability: 501,
  sidecar_unavailable: 503,
  /** No Matter storage is attached: Matter is paused until the plugin attaches it again. */
  storage_unavailable: 503,
  timeout: 504,
} as const;

export type ErrorCode = keyof typeof ERROR_STATUS;
export const ERROR_CODES = Object.keys(ERROR_STATUS) as [ErrorCode, ...ErrorCode[]];
export const errorCodeSchema = z.enum(ERROR_CODES);

export const errorEnvelopeSchema = z.strictObject({
  error: z.strictObject({
    code: errorCodeSchema,
    message: z.string().min(1).max(1_000),
    correlationId: uuidSchema,
    retryable: z.boolean(),
    /** `uncertain` means the effect on the physical device is unknown. Never retry automatically. */
    outcome: z.enum(['uncertain']).optional(),
    details: z.record(z.string(), z.unknown()).optional(),
  }),
});
export type ErrorEnvelope = z.infer<typeof errorEnvelopeSchema>;

export const unsupportedCapabilityDetailsSchema = z.strictObject({
  family: z.enum(FEATURE_FAMILIES),
});

/** The sidecar's 401 hint. It names the header format, so clients pass it to the administrator unchanged. */
export const UNAUTHORIZED_MESSAGE = 'A valid service token is required: send "Authorization: Bearer <token>".';

const RETRYABLE: ReadonlySet<ErrorCode> = new Set(['sidecar_unavailable', 'storage_unavailable']);

export function buildError(
  code: ErrorCode,
  message: string,
  correlationId: string,
  extra: { details?: Record<string, unknown>; outcome?: 'uncertain'; retryable?: boolean } = {},
): ErrorEnvelope {
  const retryable = extra.outcome === 'uncertain' ? false : (extra.retryable ?? RETRYABLE.has(code));
  return {
    error: {
      code,
      message,
      correlationId,
      retryable,
      ...(extra.outcome ? { outcome: extra.outcome } : {}),
      ...(extra.details ? { details: extra.details } : {}),
    },
  };
}
