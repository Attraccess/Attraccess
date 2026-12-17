import { z } from 'zod';

/**
 * HTTP and MQTT devices an administrator defines: what Attraccess sends and reads over HTTP and MQTT to make a device out of
 * something it has no plugin for. Core stores only this definition, never values.
 *
 * Keys are stable, because saved flow nodes refer to them. Names are the administrator's own, in one language.
 */

/** The provider key of the devices administrators define over HTTP in flow nodes. */
export const HTTP_DEVICE_PROVIDER = 'http';
/** The provider key of the devices administrators define over MQTT in flow nodes. */
export const MQTT_DEVICE_PROVIDER = 'mqtt';

/** A device is HTTP or MQTT, never both. The kind is also the key of its provider. */
export const CUSTOM_DEVICE_KINDS = ['http', 'mqtt'] as const;
export type CustomDeviceKind = (typeof CUSTOM_DEVICE_KINDS)[number];

/** The provider keys of the devices administrators define, by kind. */
export const CUSTOM_DEVICE_PROVIDERS = {
  http: HTTP_DEVICE_PROVIDER,
  mqtt: MQTT_DEVICE_PROVIDER,
} as const satisfies Record<CustomDeviceKind, string>;

/** Whether the provider key is that of devices an administrator defined (HTTP or MQTT). */
export const isCustomDeviceProvider = (provider: string): provider is CustomDeviceKind =>
  (CUSTOM_DEVICE_KINDS as readonly string[]).includes(provider);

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

const KeySchema = z
  .string()
  .max(80)
  .regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/, 'Use letters, digits, - and _, starting with a letter');
const NameSchema = z.string().trim().min(1).max(200);
const QosSchema = z.number().int().min(0).max(2);
/** A place in a JSON text, such as `ENERGY.Power` or `sensors[0].value`. Empty or null: the whole text. */
const PathSchema = z.string().max(500).nullable().default(null);

/**
 * A header of a connection or of one request. The value of a secret one is stored encrypted and never leaves the API:
 * answers carry `value: null`, and sending null back keeps what is stored.
 */
export const CustomDeviceHeaderSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(200)
    .regex(/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/, 'Not a valid header name'),
  value: z.string().max(10_000).nullable(),
  secret: z.boolean().default(false),
});

/** `password` and `token` are always secret and follow the rule of secret headers. */
export const CustomDeviceLoginSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('none') }),
  z.object({
    type: z.literal('basic'),
    username: z.string().max(1000),
    password: z.string().max(10_000).nullable(),
  }),
  z.object({ type: z.literal('bearer'), token: z.string().max(10_000).nullable() }),
]);

export const CustomDeviceConnectionSchema = z.discriminatedUnion('kind', [
  z.object({ id: KeySchema, kind: z.literal('mqtt'), serverId: z.number().int().positive() }),
  z.object({
    id: KeySchema,
    kind: z.literal('http'),
    /** Scheme, host and optionally port and path. Requests of the device add their own path. */
    baseUrl: z
      .string()
      .trim()
      .max(2000)
      .regex(/^https?:\/\/[^\s/?#@]+([/?#][^\s]*)?$/i, 'Enter an address such as http://192.168.1.20'),
    login: CustomDeviceLoginSchema.default({ type: 'none' }),
    headers: z.array(CustomDeviceHeaderSchema).max(50).default([]),
  }),
]);

/**
 * An HTTP request. With a connection, `path` is added to its address and its login is sent. Without one, `path` is a
 * full URL and no login of the device is ever sent.
 */
export const CustomDeviceHttpRequestSchema = z.object({
  kind: z.literal('http'),
  connectionId: KeySchema.nullable(),
  method: z.string().trim().min(1).max(500).default('GET'),
  path: z.string().max(10_000).default(''),
  headers: z.array(CustomDeviceHeaderSchema).max(50).default([]),
  body: z.string().max(1_000_000).default(''),
});

const TopicSchema = z.string().min(1).max(10_000);

export const CustomDeviceStateSourceSchema = z.discriminatedUnion('kind', [
  /** States with the same request share one poll. */
  CustomDeviceHttpRequestSchema.extend({
    pollSeconds: z
      .number()
      .int()
      .min(CUSTOM_DEVICE_MIN_POLL_SECONDS)
      .max(86_400)
      .default(CUSTOM_DEVICE_DEFAULT_POLL_SECONDS),
  }),
  /** `qos` null: the default of the server. */
  z.object({
    kind: z.literal('mqtt'),
    connectionId: KeySchema,
    topic: TopicSchema,
    qos: QosSchema.nullable().default(null),
    /** Unavailable after this long without a message; null: never because of silence. */
    staleAfterMinutes: z.number().int().min(1).max(525_600).nullable().default(null),
  }),
]);

export const CustomDeviceStateSchema = z.object({
  key: KeySchema,
  name: NameSchema,
  source: CustomDeviceStateSourceSchema,
  path: PathSchema,
  type: z.enum(['boolean', 'number', 'enum', 'text', 'datetime']),
  unit: z.string().max(40).nullable().default(null),
  /** Numbers are multiplied by it. */
  factor: z.number().nullable().default(null),
  /** Texts that mean on and off. Null: the usual ones (on/off, true/false, 1/0). */
  onValue: z.string().max(1000).nullable().default(null),
  offValue: z.string().max(1000).nullable().default(null),
  /** The choices of an `enum`; `match` is the text the device sends. */
  options: z
    .array(z.object({ value: KeySchema.or(z.string().min(1).max(200)), name: NameSchema, match: z.string().max(1000) }))
    .max(200)
    .default([]),
  cumulative: z.boolean().default(false),
});

export const CustomDeviceEventSchema = z.object({
  key: KeySchema,
  name: NameSchema,
  connectionId: KeySchema,
  /** A topic filter; `+` and `#` are allowed. */
  topic: TopicSchema,
  qos: QosSchema.nullable().default(null),
  /** Messages the broker kept count too, so the event may happen right after a start. */
  includeRetained: z.boolean().default(false),
  /** Only messages with this value count. Null: all. */
  match: z
    .object({ path: PathSchema, value: z.string().max(10_000) })
    .nullable()
    .default(null),
});

const ArgumentBase = {
  key: KeySchema,
  name: NameSchema,
  required: z.boolean().default(true),
};

/** Used in an action as `{{args.key}}`. */
export const CustomDeviceArgumentSchema = z.discriminatedUnion('type', [
  z.object({
    ...ArgumentBase,
    type: z.literal('text'),
    default: z.string().max(10_000).nullable().default(null),
    multiline: z.boolean().default(false),
  }),
  z.object({
    ...ArgumentBase,
    type: z.literal('number'),
    min: z.number().nullable().default(null),
    max: z.number().nullable().default(null),
    step: z.number().positive().nullable().default(null),
    unit: z.string().max(40).nullable().default(null),
    default: z.number().nullable().default(null),
  }),
  z.object({ ...ArgumentBase, type: z.literal('boolean'), default: z.boolean().nullable().default(null) }),
  z.object({
    ...ArgumentBase,
    type: z.literal('choice'),
    options: z
      .array(z.object({ value: z.string().min(1).max(1000), name: NameSchema }))
      .min(1)
      .max(200),
    default: z.string().nullable().default(null),
  }),
  z.object({ ...ArgumentBase, type: z.literal('color'), default: z.string().nullable().default(null) }),
  z.object({
    ...ArgumentBase,
    type: z.literal('duration'),
    min: z.number().int().min(0).nullable().default(null),
    max: z.number().int().min(0).nullable().default(null),
    default: z.number().int().min(0).nullable().default(null),
  }),
]);

/** `{{args.key}}` in path, header values, body, topic and message is replaced by the value as it is. */
export const CustomDeviceActionSchema = z.object({
  key: KeySchema,
  name: NameSchema,
  arguments: z.array(CustomDeviceArgumentSchema).max(50).default([]),
  request: z.discriminatedUnion('kind', [
    CustomDeviceHttpRequestSchema,
    z.object({
      kind: z.literal('mqtt'),
      connectionId: KeySchema,
      topic: TopicSchema,
      payload: z.string().max(1_000_000).default(''),
      /** Null: the default of the server. */
      qos: QosSchema.nullable().default(null),
      retain: z.boolean().nullable().default(null),
      /** The device answers on this topic (`+` and `#` allowed). */
      reply: z
        .object({
          topic: TopicSchema,
          timeoutSeconds: z.number().int().positive().default(CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS),
        })
        .nullable()
        .default(null),
    }),
  ]),
  /**
   * HTTP: wait for the answer. MQTT: wait until the broker took the message (a reply is always waited for). Without
   * it the action is done as soon as it was sent, and a later failure is only logged.
   */
  waitForAnswer: z.boolean().default(true),
  /** Null: no limit. */
  timeoutSeconds: z.number().int().positive().nullable().default(CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS),
});

/** The device says itself whether it is online, on its own topic. Both values are compared with the text at `path`. */
export const CustomDeviceAvailabilitySchema = z.object({
  connectionId: KeySchema,
  topic: TopicSchema,
  path: PathSchema,
  online: z.string().min(1).max(1000),
  offline: z.string().min(1).max(1000),
});

function findDuplicate(values: readonly string[]): number {
  return values.findIndex((value, index) => values.indexOf(value) !== index);
}

export const CustomDeviceDefinitionSchema = z
  .object({
    type: z.enum(CUSTOM_DEVICE_TYPES).default('other'),
    model: z.string().max(200).nullable().default(null),
    /** What the discovery search found it by; null for a device that was not found that way. */
    discoveryId: z.string().max(500).nullable().default(null),
    connections: z.array(CustomDeviceConnectionSchema).max(100).default([]),
    availability: CustomDeviceAvailabilitySchema.nullable().default(null),
    states: z.array(CustomDeviceStateSchema).max(500).default([]),
    events: z.array(CustomDeviceEventSchema).max(500).default([]),
    actions: z.array(CustomDeviceActionSchema).max(500).default([]),
  })
  .superRefine((definition, context) => {
    const issue = (path: (string | number)[], message: string) => context.addIssue({ code: 'custom', path, message });
    for (const list of ['states', 'events', 'actions'] as const) {
      const duplicate = findDuplicate(definition[list].map(({ key }) => key));
      if (duplicate >= 0) issue([list, duplicate, 'key'], 'This key is used twice');
    }
    const duplicate = findDuplicate(definition.connections.map(({ id }) => id));
    if (duplicate >= 0) issue(['connections', duplicate, 'id'], 'This ID is used twice');

    const kindOf = new Map(definition.connections.map((connection) => [connection.id, connection.kind]));
    const uses = (path: (string | number)[], connectionId: string | null, kind: 'mqtt' | 'http') => {
      if (connectionId !== null && kindOf.get(connectionId) !== kind)
        issue([...path, 'connectionId'], `Choose a connection of the kind ${kind.toUpperCase()}`);
    };
    if (definition.availability) uses(['availability'], definition.availability.connectionId, 'mqtt');
    definition.states.forEach(({ source }, i) => uses(['states', i, 'source'], source.connectionId, source.kind));
    definition.events.forEach((event, i) => uses(['events', i], event.connectionId, 'mqtt'));
    definition.actions.forEach(({ request, arguments: args }, i) => {
      uses(['actions', i, 'request'], request.connectionId, request.kind);
      const twice = findDuplicate(args.map(({ key }) => key));
      if (twice >= 0) issue(['actions', i, 'arguments', twice, 'key'], 'This key is used twice');
    });
  });

export type CustomDeviceDefinition = z.output<typeof CustomDeviceDefinitionSchema>;
export type CustomDeviceDefinitionInput = z.input<typeof CustomDeviceDefinitionSchema>;
export type CustomDeviceConnection = z.output<typeof CustomDeviceConnectionSchema>;
export type CustomDeviceHeader = z.output<typeof CustomDeviceHeaderSchema>;
export type CustomDeviceLogin = z.output<typeof CustomDeviceLoginSchema>;
export type CustomDeviceHttpRequest = z.output<typeof CustomDeviceHttpRequestSchema>;
export type CustomDeviceStateDefinition = z.output<typeof CustomDeviceStateSchema>;
export type CustomDeviceEventDefinition = z.output<typeof CustomDeviceEventSchema>;
export type CustomDeviceArgument = z.output<typeof CustomDeviceArgumentSchema>;
export type CustomDeviceActionDefinition = z.output<typeof CustomDeviceActionSchema>;

/** A stored HTTP or MQTT device. Secret values in the definition are encrypted. */
export interface CustomDeviceRecord {
  /** A UUID, so a flow file of another installation never points at the wrong device. */
  id: string;
  /** What the definition may contain: HTTP devices only HTTP, MQTT devices only MQTT. Never changes. */
  kind: CustomDeviceKind;
  name: string;
  definition: CustomDeviceDefinition;
  createdAt: Date;
  updatedAt: Date;
}
