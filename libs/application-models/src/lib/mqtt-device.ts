import { z } from 'zod';
import {
  checkUniqueKeys,
  CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS,
  CustomDeviceArgumentSchema,
  CustomDeviceKeySchema,
  CustomDeviceNameSchema,
  CustomDeviceValuePathSchema,
  customDeviceSetsField,
  customDeviceStateFields,
} from './device-model-shared';

/**
 * An MQTT device an administrator defines: what Attraccess listens to and publishes on one MQTT server to make a device
 * out of something it has no plugin for. Core stores only this definition, never values. An MQTT device uses exactly
 * one server and has no logins or headers of its own.
 */

export const CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS = 10;
export const CustomDeviceQosSchema = z.number().int().min(0).max(2);

const TopicSchema = z.string().min(1).max(10_000);

/** `qos` null: the default of the server. */
export const MqttDeviceStateSourceSchema = z
  .object({
    topic: TopicSchema,
    qos: CustomDeviceQosSchema.nullable().default(null),
    /** Unavailable after this long without a message; null: never because of silence. */
    staleAfterMinutes: z.number().int().min(1).max(525_600).nullable().default(null),
  })
  .strict();

export const MqttDeviceStateSchema = z
  .object({ ...customDeviceStateFields, source: MqttDeviceStateSourceSchema })
  .strict();

export const MqttDeviceEventSchema = z
  .object({
    key: CustomDeviceKeySchema,
    name: CustomDeviceNameSchema,
    /** A topic filter; `+` and `#` are allowed. */
    topic: TopicSchema,
    qos: CustomDeviceQosSchema.nullable().default(null),
    /** Messages the broker kept count too, so the event may happen right after a start. */
    includeRetained: z.boolean().default(false),
    /** Only messages with this value count. Null: all. */
    match: z
      .object({ path: CustomDeviceValuePathSchema, value: z.string().max(10_000) })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();

export const MqttDeviceRequestSchema = z
  .object({
    topic: TopicSchema,
    payload: z.string().max(1_000_000).default(''),
    /** Null: the default of the server. */
    qos: CustomDeviceQosSchema.nullable().default(null),
    retain: z.boolean().nullable().default(null),
    /** The device answers on this topic (`+` and `#` allowed). */
    reply: z
      .object({
        topic: TopicSchema,
        timeoutSeconds: z.number().int().positive().default(CUSTOM_DEVICE_DEFAULT_REPLY_SECONDS),
      })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();

/** `{{args.key}}` in topic and message is replaced by the value as it is. */
export const MqttDeviceActionSchema = z
  .object({
    key: CustomDeviceKeySchema,
    name: CustomDeviceNameSchema,
    arguments: z.array(CustomDeviceArgumentSchema).max(50).default([]),
    request: MqttDeviceRequestSchema,
    /**
     * Wait until the broker took the message (a reply is always waited for). Without it the action is done as soon as
     * it was sent, and a later failure is only logged.
     */
    waitForAnswer: z.boolean().default(true),
    /** Null: no limit. */
    timeoutSeconds: z.number().int().positive().nullable().default(CUSTOM_DEVICE_DEFAULT_ACTION_SECONDS),
    sets: customDeviceSetsField,
  })
  .strict();

/** The device says itself whether it is online, on its own topic. Both values are compared with the text at `path`. */
export const MqttDeviceAvailabilitySchema = z
  .object({
    topic: TopicSchema,
    path: CustomDeviceValuePathSchema,
    online: z.string().min(1).max(1000),
    offline: z.string().min(1).max(1000),
  })
  .strict();

export const MqttDeviceDefinitionSchema = z
  .object({
    /** What the discovery search found it by; null for a device that was not found that way. */
    discoveryId: z.string().max(500).nullable().default(null),
    /**
     * The logo of the project the discovery search or a template recognised it by; not shown in the form. Kept when a change leaves
     * it out.
     */
    picture: z
      .object({ logo: z.string().min(1).max(50) })
      .strict()
      .optional(),
    /** The MQTT server the device is on. */
    serverId: z.number().int().positive(),
    availability: MqttDeviceAvailabilitySchema.nullable().default(null),
    states: z.array(MqttDeviceStateSchema).max(500).default([]),
    events: z.array(MqttDeviceEventSchema).max(500).default([]),
    actions: z.array(MqttDeviceActionSchema).max(500).default([]),
  })
  .strict()
  .superRefine(checkUniqueKeys);

export type MqttDeviceDefinition = z.output<typeof MqttDeviceDefinitionSchema>;
/** What a device is recognised by; not every device has it. */
export type MqttDevicePicture = NonNullable<MqttDeviceDefinition['picture']>;
export type MqttDeviceDefinitionInput = z.input<typeof MqttDeviceDefinitionSchema>;
export type MqttDeviceAvailability = z.output<typeof MqttDeviceAvailabilitySchema>;
export type MqttDeviceState = z.output<typeof MqttDeviceStateSchema>;
export type MqttDeviceEvent = z.output<typeof MqttDeviceEventSchema>;
export type MqttDeviceAction = z.output<typeof MqttDeviceActionSchema>;
export type MqttDeviceRequest = z.output<typeof MqttDeviceRequestSchema>;
