// The storage channel: the sidecar keeps nothing on disk. The plugin connects to `STORAGE_PATH` with the same token and
// release headers as the event stream, attaches, and from then on answers the sidecar's storage requests. Exactly one
// attachment exists at a time. Values carry fabric secrets, so the channel exists only over TLS or loopback.
import { z } from 'zod';
import { MAX_STORAGE_MESSAGE_BYTES, WIRE_VERSION } from './constants';
import { errorEnvelopeSchema } from './errors';
import { fabricStatusSchema } from './families';

export const STORAGE_PATH = '/v1/storage';

/** A storage context segment or key. matter.js refuses dots in both; the plugin joins segments with them. */
const segmentSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(/^[^.]+$/);
export const MAX_STORAGE_CONTEXT_DEPTH = 16;
/** The longest context the plugin stores: its segments joined with dots, as its `context` column holds it. */
export const MAX_STORAGE_CONTEXT_LENGTH = 512;
export const storageContextSchema = z
  .array(segmentSchema)
  .max(MAX_STORAGE_CONTEXT_DEPTH)
  .refine((context) => context.join('.').length <= MAX_STORAGE_CONTEXT_LENGTH, {
    message: `The context joined with dots is longer than ${MAX_STORAGE_CONTEXT_LENGTH} characters.`,
  });
export const storageKeySchema = segmentSchema;
/** A value as matter.js's tagged JSON. Opaque to the plugin, which encrypts it. */
export const storageValueSchema = z.string().max(MAX_STORAGE_MESSAGE_BYTES);
const storageValuesSchema = z.record(storageKeySchema, storageValueSchema);

/** One change of a transaction. */
export const storageChangeSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('set'), context: storageContextSchema, values: storageValuesSchema }),
  z.strictObject({ type: z.literal('delete'), context: storageContextSchema, key: storageKeySchema }),
  /** Removes every key of the context and of every context below it. */
  z.strictObject({ type: z.literal('clear'), context: storageContextSchema }),
]);
export type StorageChange = z.infer<typeof storageChangeSchema>;
export const MAX_STORAGE_CHANGES = 10_000;

export const storageOperationSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('get'), context: storageContextSchema, key: storageKeySchema }),
  z.strictObject({ op: z.literal('keys'), context: storageContextSchema }),
  z.strictObject({ op: z.literal('values'), context: storageContextSchema }),
  /** The names of the contexts directly below the context. */
  z.strictObject({ op: z.literal('contexts'), context: storageContextSchema }),
  /** All changes or none. Answered only after they are durably committed. */
  z.strictObject({ op: z.literal('commit'), changes: z.array(storageChangeSchema).min(1).max(MAX_STORAGE_CHANGES) }),
]);
export type StorageOperation = z.infer<typeof storageOperationSchema>;

/** The result of each operation, by its `op`. */
export const storageResultSchemas = {
  get: z.strictObject({ value: storageValueSchema.nullable() }),
  keys: z.strictObject({ keys: z.array(z.string()) }),
  values: z.strictObject({ values: storageValuesSchema }),
  contexts: z.strictObject({ contexts: z.array(z.string()) }),
  commit: z.strictObject({}),
} as const;
export type StorageResult<Op extends StorageOperation['op']> = z.infer<(typeof storageResultSchemas)[Op]>;

const requestIdSchema = z.int().min(1);

/** Plugin to sidecar. */
export const storageClientMessageSchema = z.discriminatedUnion('type', [
  /** The first message: take ownership of the sidecar's storage. */
  z.strictObject({ type: z.literal('attach'), wireVersion: z.literal(WIRE_VERSION) }),
  /** Pause Matter, writing out what is still buffered, then release the storage. */
  z.strictObject({ type: z.literal('detach') }),
  /** The answer to a request; `result` matches the request's `op` (`storageResultSchemas`). */
  z.strictObject({
    type: z.literal('response'),
    id: requestIdSchema,
    result: z.record(z.string(), z.unknown()),
  }),
  /** The request failed and changed nothing. The sidecar pauses Matter and drops the channel. */
  z.strictObject({ type: z.literal('failure'), id: requestIdSchema, message: z.string().max(200) }),
]);
export type StorageClientMessage = z.infer<typeof storageClientMessageSchema>;

/** Sidecar to plugin. */
export const storageServerMessageSchema = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('request'), id: requestIdSchema, request: storageOperationSchema }),
  /** The storage is attached and Matter runs again. */
  z.strictObject({ type: z.literal('attached'), fabric: fabricStatusSchema }),
  /** Matter is paused after a `detach`; the sidecar closes the channel. */
  z.strictObject({ type: z.literal('detached') }),
  /** The attach was refused or Matter could not start from the storage; the sidecar closes the channel. */
  z.strictObject({ type: z.literal('error'), ...errorEnvelopeSchema.shape }),
]);
export type StorageServerMessage = z.infer<typeof storageServerMessageSchema>;
