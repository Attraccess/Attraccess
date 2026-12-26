// What the message of an MQTT action sets on a device that listens on `<address>/set`, as Zigbee2MQTT devices do.
import type { MqttDeviceAction } from '@attraccess/application-models';

export interface Written {
  /** With the endpoint, as in the device's own messages: `state_l2`. */
  property: string;
  value: string;
  /** The argument the value comes from, when whoever uses the action gives it. */
  argument?: string;
}

const PLACEHOLDER = /"?\{\{\s*args\.([A-Za-z0-9_-]+)\s*\}\}"?/g;
const WHOLE = /^\{\{\s*args\.([A-Za-z0-9_-]+)\s*\}\}$/;
/** Before the name of an argument that stands for a value. */
const GIVEN = '\u0000';

/** The first argument in a value of the message, also inside an object such as a color. */
function argumentIn(value: unknown): string | undefined {
  if (typeof value === 'string') return value.startsWith(GIVEN) ? value.slice(1) : undefined;
  if (typeof value !== 'object' || value === null) return undefined;
  for (const inner of Object.values(value)) {
    const found = argumentIn(inner);
    if (found) return found;
  }
  return undefined;
}

function written(property: string, raw: unknown): Written {
  const argument = argumentIn(raw);
  if (argument) return { property, value: '', argument };
  return { property, value: typeof raw === 'string' ? raw.trim() : JSON.stringify(raw) };
}

function objectIn(payload: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(payload);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/** Everything the message sets; null when it goes elsewhere or nobody can tell. */
export function writtenBy({ request }: MqttDeviceAction, address: string | undefined): Written[] | null {
  if (!address || !request.topic.startsWith(`${address}/`)) return null;
  const levels = request.topic.slice(address.length + 1).split('/');
  // `<device>/set`, `<device>/<endpoint>/set` or `<device>/set/<property>`.
  const at = levels.indexOf('set');
  if (at < 0 || at > 1 || levels.length > at + 2) return null;
  const endpoint = at === 1 ? `_${levels[0]}` : '';
  const own = levels[at + 1];
  // JSON has no zero character as it is, so it stands in as an escape.
  const text = request.payload.replace(PLACEHOLDER, (_all, name: string) => `"\\u0000${name}"`);
  const object = objectIn(text);
  if (object && !own) {
    const entries = Object.entries(object);
    return entries.length ? entries.map(([property, value]) => written(`${property}${endpoint}`, value)) : null;
  }
  const value = request.payload.trim().replace(WHOLE, (_all, name: string) => `${GIVEN}${name}`);
  if (own) return [written(`${own}${endpoint}`, value)];
  // A bare ON or OFF on `set` switches the device.
  return /^(on|off|toggle)$/i.test(value.trim()) ? [written(`state${endpoint}`, value)] : null;
}

const switchesOn = ({ property, value }: Written) => /^state(_|$)/.test(property) && /^on$/i.test(value);

/** What the action is about, and what its message sets besides. A light that gets a brightness goes on anyway. */
export function mainWritten(all: readonly Written[]): { main: Written; others: Written[] } {
  const main =
    all.find(({ argument }) => argument) ?? all.find(({ property }) => /^state(_|$)/.test(property)) ?? all[0];
  return { main, others: all.filter((entry) => entry !== main && !switchesOn(entry)) };
}
