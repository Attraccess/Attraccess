// What a provider says is taken as it is everywhere. A plugin that leaves something out must not break the devices of the
// others, so what comes in is looked at once.
import { DEVICE_HEALTH_STATES, type DeviceDescription } from '@attraccess/plugins-backend-sdk';

type Loose = Record<string, unknown>;

const fieldsOf = (value: unknown): Loose => (typeof value === 'object' && value !== null ? (value as Loose) : {});
const isText = (value: unknown): boolean => typeof value === 'string';
const isNamed = (value: unknown): boolean => {
  const { key, name } = fieldsOf(value);
  return isText(key) && isText(fieldsOf(name).en) && isText(fieldsOf(name).de);
};
const areNamed = (value: unknown): boolean => Array.isArray(value) && value.every(isNamed);

function problemOfPart(part: unknown): string | null {
  if (!isNamed(part)) return 'a part without a key or a name in both languages';
  const { key, ...fields } = fieldsOf(part);
  const wrong = ['states', 'events', 'actions'].find((field) => !areNamed(fields[field]));
  return wrong ? `no usable ${wrong} in the part "${key}"` : null;
}

function problemOf(device: unknown): string | null {
  const { id, name, health, parts } = fieldsOf(device);
  if (!isText(id) || !isText(name)) return 'no id or name';
  if (!DEVICE_HEALTH_STATES.some((state) => state === fieldsOf(health).state)) return 'no usable health';
  if (!Array.isArray(parts)) return 'no parts';
  return parts.map(problemOfPart).find((problem) => problem !== null) ?? null;
}

/** The description as it is. Throws when something is missing that everybody relies on. */
export function checkedDescription(device: DeviceDescription): DeviceDescription {
  const problem = problemOf(device);
  if (problem) throw new Error(`The description of the device ${String(fieldsOf(device).id)} has ${problem}.`);
  return device;
}
