import { z } from 'zod';
import {
  checkUniqueKeys,
  CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
  CUSTOM_DEVICE_DEFAULT_POLL_SECONDS,
  CUSTOM_DEVICE_MIN_POLL_SECONDS,
  CUSTOM_DEVICE_TYPES,
  CustomDeviceArgumentSchema,
  CustomDeviceHeaderSchema,
  CustomDeviceKeySchema,
  CustomDeviceLoginSchema,
  CustomDeviceNameSchema,
  customDeviceStateFields,
  findDuplicate,
} from './device-model-shared';

/**
 * An HTTP device an administrator defines: what Attraccess asks for and sends over HTTP to make a device out of something
 * it has no plugin for. Core stores only this definition, never values. An HTTP device has no events and cannot say
 * itself whether it is online.
 */

/** One address with its login and headers; the requests of the device go through it. */
export const HttpDeviceConnectionSchema = z
  .object({
    id: CustomDeviceKeySchema,
    /** Scheme, host and optionally port and path. Requests of the device add their own path. */
    baseUrl: z
      .string()
      .trim()
      .max(2000)
      .regex(/^https?:\/\/[^\s/?#@]+([/?#][^\s]*)?$/i, 'Enter an address such as http://192.168.1.20'),
    login: CustomDeviceLoginSchema.default({ type: 'none' }),
    headers: z.array(CustomDeviceHeaderSchema).max(50).default([]),
  })
  .strict();

/**
 * An HTTP request. With a connection, `path` is added to its address and its login is sent. Without one, `path` is a
 * full URL and no login of the device is ever sent.
 */
export const HttpDeviceRequestSchema = z
  .object({
    connectionId: CustomDeviceKeySchema.nullable(),
    method: z.string().trim().min(1).max(500).default('GET'),
    path: z.string().max(10_000).default(''),
    headers: z.array(CustomDeviceHeaderSchema).max(50).default([]),
    body: z.string().max(1_000_000).default(''),
  })
  .strict();

/** States with the same request share one poll. */
export const HttpDeviceStateSourceSchema = HttpDeviceRequestSchema.extend({
  pollSeconds: z
    .number()
    .int()
    .min(CUSTOM_DEVICE_MIN_POLL_SECONDS)
    .max(86_400)
    .default(CUSTOM_DEVICE_DEFAULT_POLL_SECONDS),
}).strict();

export const HttpDeviceStateSchema = z
  .object({ ...customDeviceStateFields, source: HttpDeviceStateSourceSchema })
  .strict();

/** `{{args.key}}` in path, header values and body is replaced by the value as it is. */
export const HttpDeviceActionSchema = z
  .object({
    key: CustomDeviceKeySchema,
    name: CustomDeviceNameSchema,
    arguments: z.array(CustomDeviceArgumentSchema).max(50).default([]),
    request: HttpDeviceRequestSchema,
    /** Wait for the answer. Without it the action is done as soon as it was sent, and a later failure is only logged. */
    waitForAnswer: z.boolean().default(true),
    /** Null: no limit. */
    timeoutSeconds: z.number().int().positive().nullable().default(CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS),
  })
  .strict();

export const HttpDeviceDefinitionSchema = z
  .object({
    type: z.enum(CUSTOM_DEVICE_TYPES).default('other'),
    model: z.string().max(200).nullable().default(null),
    connections: z.array(HttpDeviceConnectionSchema).max(100).default([]),
    states: z.array(HttpDeviceStateSchema).max(500).default([]),
    actions: z.array(HttpDeviceActionSchema).max(500).default([]),
  })
  .strict()
  .superRefine((definition, context) => {
    checkUniqueKeys(definition, context);
    const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message });
    const duplicate = findDuplicate(definition.connections.map(({ id }) => id));
    if (duplicate >= 0) issue(['connections', duplicate, 'id'], 'This ID is used twice');

    const known = new Set(definition.connections.map(({ id }) => id));
    const uses = (path: (string | number)[], connectionId: string | null) => {
      if (connectionId !== null && !known.has(connectionId))
        issue([...path, 'connectionId'], 'Choose a connection of this device');
    };
    definition.states.forEach(({ source }, i) => uses(['states', i, 'source'], source.connectionId));
    definition.actions.forEach(({ request }, i) => uses(['actions', i, 'request'], request.connectionId));
  });

export type HttpDeviceDefinition = z.output<typeof HttpDeviceDefinitionSchema>;
export type HttpDeviceDefinitionInput = z.input<typeof HttpDeviceDefinitionSchema>;
export type HttpDeviceConnection = z.output<typeof HttpDeviceConnectionSchema>;
export type HttpDeviceRequest = z.output<typeof HttpDeviceRequestSchema>;
export type HttpDeviceState = z.output<typeof HttpDeviceStateSchema>;
export type HttpDeviceAction = z.output<typeof HttpDeviceActionSchema>;

/** A stored HTTP device. Secret values in the definition are encrypted. */
export interface HttpDeviceRecord {
  /** A UUID, so a flow file of another installation never points at the wrong device. */
  id: string;
  name: string;
  definition: HttpDeviceDefinition;
  createdAt: Date;
  updatedAt: Date;
}
