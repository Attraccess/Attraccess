// What an MQTT device somebody defined reads and writes, in the terms a device says it with (`mqtt` in the SDK): one
// field of the JSON on its topic, or one it takes on `<topic>/set`. That is how Zigbee2MQTT devices talk.
import type { MqttDeviceAction, MqttDeviceDefinition } from '@attraccess/application-models';
import type { DeviceDescription } from '@attraccess/plugins-backend-sdk';
import { pathSteps } from '../../../devices/custom/model/value-path';
import { usesAddress } from './mqtt-address';

/** An MQTT device and where the device that replaces it is heard. */
export interface MqttOrigin {
  definition: MqttDeviceDefinition;
  address: string;
  /**
   * It is over topics of that very device, so everything can be compared. Otherwise it is another device, or the same
   * under an old name: then only what is called the same can be, and the rest is what a person says.
   */
  own: boolean;
  /** The fields the other device puts its values in. */
  fields: ReadonlySet<string>;
}

export function originOf(
  definition: MqttDeviceDefinition | undefined,
  { mqttAddress, parts }: Pick<DeviceDescription, 'mqttAddress' | 'parts'>,
): MqttOrigin | undefined {
  if (!definition || !mqttAddress) return undefined;
  const fields = parts.flatMap(({ states }) => states.flatMap(({ mqtt }) => mqtt?.property ?? []));
  return {
    definition,
    address: mqttAddress.topic,
    own: usesAddress(definition, mqttAddress),
    fields: new Set(fields),
  };
}

/** One field a message sets: to a fixed value, or to what whoever uses the action gives. */
export type Written = { property: string } & (
  { value: string; argument?: undefined } | { argument: string; value?: undefined }
);

const PLACEHOLDER = /"?\{\{\s*args\.([A-Za-z0-9_-]+)\s*\}\}"?/g;
/** Before the name of an argument that stands for a value. */
const GIVEN = '\u0000';
/** What Zigbee2MQTT takes on `set` without JSON. */
const WORDS = /^(on|off|toggle|open|close|stop|lock|unlock)$/i;

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function writtenAt(property: string, value: unknown): Written[] {
  if (isObject(value)) return Object.entries(value).flatMap(([key, inner]) => writtenAt(`${property}.${key}`, inner));
  if (typeof value !== 'string') return [{ property, value: JSON.stringify(value) }];
  return [value.startsWith(GIVEN) ? { property, argument: value.slice(1) } : { property, value: value.trim() }];
}

function parsed(payload: string): unknown {
  // JSON has no zero character as it is, so it stands in as an escape.
  const text = payload.replace(PLACEHOLDER, (_all, name: string) => `"\\u0000${name}"`);
  try {
    return JSON.parse(text);
  } catch {
    // An attribute topic takes a plain text. A text around an argument is nothing that can be compared.
    return payload.includes('{{') ? undefined : payload.trim();
  }
}

/** What Zigbee2MQTT calls the channels of a device; where the device ends is not known for other topics. */
const ENDPOINT = /^(l?\d+|left|right|center|top|bottom|up|down)$/i;

/** The levels after the device: `set`, `<endpoint>/set` or `set/<field>`. */
function targetOf(topic: string, { address, own }: MqttOrigin): { endpoint: string; field?: string } | null {
  if (own && !topic.startsWith(`${address}/`)) return null;
  const levels = own
    ? topic.slice(address.length + 1).split('/')
    : topic.split('/').slice(topic.endsWith('/set') ? -2 : -3);
  const at = levels.indexOf('set');
  if (at < 0 || at > 1 || levels.length > at + 2) return null;
  // `<server>/<device>/<endpoint>/set`: with a level less it is the device that is called so.
  const isEndpoint = at === 1 && (own || (topic.split('/').length > 3 && ENDPOINT.test(levels[0])));
  return { endpoint: isEndpoint ? `_${levels[0]}` : '', field: levels[at + 1] };
}

/** Everything the message of an action sets; null when it goes elsewhere or nobody can tell. */
export function writtenBy({ request }: Pick<MqttDeviceAction, 'request'>, origin: MqttOrigin): Written[] | null {
  const target = targetOf(request.topic, origin);
  const content = parsed(request.payload);
  if (!target || content === undefined) return null;
  const { endpoint, field } = target;
  if (field) return writtenAt(`${field}${endpoint}`, content);
  if (isObject(content)) {
    const all = Object.entries(content).flatMap(([key, value]) => writtenAt(`${key}${endpoint}`, value));
    return all.length ? all : null;
  }
  return typeof content === 'string' && WORDS.test(content) ? [{ property: `state${endpoint}`, value: content }] : null;
}

/** The field a value of the MQTT device is read from; null when it is none of that device. */
export function fieldAt(topic: string, path: string | null, { address, own }: MqttOrigin): string | null {
  const steps = path ? pathSteps(path) : [];
  if (!steps) return null;
  if (own && topic !== address && !topic.startsWith(`${address}/`)) return null;
  // With `output: attribute` every field has a topic of its own.
  const below = own
    ? topic
        .slice(address.length + 1)
        .split('/')
        .filter(Boolean)
    : [];
  const levels = !own && !steps.length ? topic.split('/').slice(-1) : below;
  return [...levels, ...steps].join('.') || null;
}
