import { z } from 'zod';

/**
 * What HTTP devices and MQTT devices have in common: the building blocks of their definitions. An HTTP device
 * (`http-device.ts`) and an MQTT device (`mqtt-device.ts`) are two kinds with their own model; nothing here says which
 * one a definition is.
 *
 * Keys are stable, because saved flow nodes refer to them. Names are the administrator's own, in one language.
 */

/** The provider key of the devices administrators define over HTTP in flow nodes. */
export const HTTP_DEVICE_PROVIDER = 'http';
/** The provider key of the devices administrators define over MQTT in flow nodes. */
export const MQTT_DEVICE_PROVIDER = 'mqtt';

/** The provider keys of the devices administrators define. */
export const CUSTOM_DEVICE_PROVIDER_KEYS = [HTTP_DEVICE_PROVIDER, MQTT_DEVICE_PROVIDER] as const;
export type CustomDeviceProviderKey = (typeof CUSTOM_DEVICE_PROVIDER_KEYS)[number];

/** Whether the provider key is that of devices an administrator defined (HTTP or MQTT). */
export const isCustomDeviceProvider = (provider: string): provider is CustomDeviceProviderKey =>
  (CUSTOM_DEVICE_PROVIDER_KEYS as readonly string[]).includes(provider);

export const CUSTOM_DEVICE_TYPES = [
  'plug',
  'light',
  'lock',
  'cover',
  'valve',
  'fan',
  'sensor',
  'meter',
  'button',
  'computer',
  'controller',
  'bridge',
  'other',
] as const;

export const CUSTOM_DEVICE_HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const CUSTOM_DEVICE_MIN_POLL_SECONDS = 5;
export const CUSTOM_DEVICE_DEFAULT_POLL_SECONDS = 30;
export const CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS = 10;
export const CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS = 30;

export const CustomDeviceKeySchema = z
  .string()
  .max(80)
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/, 'Use letters, digits, - and _, starting with a letter');
export const CustomDeviceNameSchema = z.string().trim().min(1).max(200);
export const CustomDeviceQosSchema = z.number().int().min(0).max(2);
/** A place in a JSON text, such as `ENERGY.Power` or `sensors[0].value`. Empty or null: the whole text. */
export const CustomDeviceValuePathSchema = z.string().max(500).nullable().default(null);

/**
 * A header of a connection or of one request. The value of a secret one is stored encrypted and never leaves the API:
 * answers carry `value: null`, and sending null back keeps what is stored.
 */
export const CustomDeviceHeaderSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/, 'Not a valid header name'),
    value: z.string().max(10_000).nullable(),
    secret: z.boolean().default(false),
  })
  .strict();

/** `password` and `token` are always secret and follow the rule of secret headers. */
export const CustomDeviceLoginSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }).strict(),
  z
    .object({
      type: z.literal('basic'),
      username: z.string().max(1000),
      password: z.string().max(10_000).nullable(),
    })
    .strict(),
  z.object({ type: z.literal('bearer'), token: z.string().max(10_000).nullable() }).strict(),
]);

/** What a state is worth, whatever it is read from: the fields of both kinds' states except where it comes from. */
export const customDeviceStateFields = {
  key: CustomDeviceKeySchema,
  name: CustomDeviceNameSchema,
  path: CustomDeviceValuePathSchema,
  type: z.enum(['boolean', 'number', 'enum', 'text', 'datetime']),
  unit: z.string().max(40).nullable().default(null),
  /** Numbers are multiplied by it. */
  factor: z.number().nullable().default(null),
  /** Texts that mean on and off. Null: the usual ones (on/off, true/false, 1/0). */
  onValue: z.string().max(1000).nullable().default(null),
  offValue: z.string().max(1000).nullable().default(null),
  /** The choices of an `enum`; `match` is the text the device sends. */
  options: z
    .array(
      z
        .object({
          value: CustomDeviceKeySchema.or(z.string().min(1).max(200)),
          name: CustomDeviceNameSchema,
          match: z.string().max(1000),
        })
        .strict(),
    )
    .max(200)
    .default([]),
  cumulative: z.boolean().default(false),
};

const ArgumentBase = {
  key: CustomDeviceKeySchema,
  name: CustomDeviceNameSchema,
  required: z.boolean().default(true),
};

/** Used in an action as `{{args.key}}`. */
export const CustomDeviceArgumentSchema = z.discriminatedUnion('type', [
  z
    .object({
      ...ArgumentBase,
      type: z.literal('text'),
      default: z.string().max(10_000).nullable().default(null),
      multiline: z.boolean().default(false),
    })
    .strict(),
  z
    .object({
      ...ArgumentBase,
      type: z.literal('number'),
      min: z.number().nullable().default(null),
      max: z.number().nullable().default(null),
      step: z.number().positive().nullable().default(null),
      unit: z.string().max(40).nullable().default(null),
      default: z.number().nullable().default(null),
    })
    .strict(),
  z.object({ ...ArgumentBase, type: z.literal('boolean'), default: z.boolean().nullable().default(null) }).strict(),
  z
    .object({
      ...ArgumentBase,
      type: z.literal('choice'),
      options: z
        .array(z.object({ value: z.string().min(1).max(1000), name: CustomDeviceNameSchema }).strict())
        .min(1)
        .max(200),
      default: z.string().nullable().default(null),
    })
    .strict(),
  z.object({ ...ArgumentBase, type: z.literal('color'), default: z.string().nullable().default(null) }).strict(),
  z
    .object({
      ...ArgumentBase,
      type: z.literal('duration'),
      min: z.number().int().min(0).nullable().default(null),
      max: z.number().int().min(0).nullable().default(null),
      default: z.number().int().min(0).nullable().default(null),
    })
    .strict(),
]);

/** The index of the first value that is already there before it, or -1. */
export function findDuplicate(values: readonly string[]): number {
  return values.findIndex((value, index) => values.indexOf(value) !== index);
}

/** Reports every key that is used twice among the states, events and actions and among the arguments of an action. */
export function checkUniqueKeys(
  definition: {
    states: readonly { key: string }[];
    events?: readonly { key: string }[];
    actions: readonly { key: string; arguments: readonly { key: string }[] }[];
  },
  context: z.RefinementCtx,
): void {
  const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message });
  const lists = { states: definition.states, events: definition.events ?? [], actions: definition.actions };
  for (const [list, items] of Object.entries(lists)) {
    const duplicate = findDuplicate(items.map(({ key }) => key));
    if (duplicate >= 0) issue([list, duplicate, 'key'], 'This key is used twice');
  }
  definition.actions.forEach(({ arguments: args }, i) => {
    const twice = findDuplicate(args.map(({ key }) => key));
    if (twice >= 0) issue(['actions', i, 'arguments', twice, 'key'], 'This key is used twice');
  });
}

/** A state as far as both kinds are alike: what its value is, not where it comes from. */
export type CustomDeviceStateValue = z.output<z.ZodObject<typeof customDeviceStateFields>>;
export type CustomDeviceHeader = z.output<typeof CustomDeviceHeaderSchema>;
export type CustomDeviceLogin = z.output<typeof CustomDeviceLoginSchema>;
export type CustomDeviceArgument = z.output<typeof CustomDeviceArgumentSchema>;
