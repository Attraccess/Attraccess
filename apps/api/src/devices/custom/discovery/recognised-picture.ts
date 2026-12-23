// Which pictures an announced device stands for, from how the projects announce themselves. Nothing is guessed: a
// device that is not recognised gets none.
import type { DevicePictureKeys } from '@attraccess/plugins-backend-sdk';
import type { Config } from './abbreviations';
import type { Group } from './found-device';

/** Who ESPHome names as manufacturer of a device without a project. */
const ESPHOME_CHIP_MAKERS = new Set(['espressif', 'raspberry pi', 'beken', 'realtek', 'host']);
/** `2025.1.0 (ESPHome 2025.1.0)` with a project, `… (config hash 0x1a2b3c4d)` and `esphome v2023.1.0 …` without. */
const ESPHOME_VERSIONS = [/\(ESPHome [^()]+\)$/, /^\S+ \(config hash 0x[0-9a-f]{8}\)$/, /^esphome v\d/];
/** `2025.1.0 (Jan  1 2025, 12:00:00)` or `(2025-01-01 12:00:00 +0100)`: only with a chip maker does it say ESPHome. */
const COMPILE_TIME =
  /^\d{4}\.\d+\.\S+ \((?:[A-Z][a-z]{2} [ \d]\d \d{4}, \d\d:\d\d:\d\d|\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?: [+-]\d{4})?)\)$/;
/** Entries of Zigbee2MQTT that are no product. */
const NO_PRODUCT = new Set(['Group', 'Bridge']);

/** No control characters and no half of an emoji: PostgreSQL refuses to store such a text. */
const STORABLE = /^[^\p{Cc}\p{Cs}]+$/u;

const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

/**
 * What a group says about its device. Tasmota describes it in full in one of the announcements only, the others just
 * name it: the first value said for a field counts.
 */
function deviceOf(entities: Group['entities']): Config {
  const known: Config = {};
  for (const { device } of entities)
    for (const [field, value] of Object.entries(device ?? {}))
      if (text(value) && !text(known[field])) known[field] = value;
  return known;
}

/** `<description> (<model>)`: the last group of brackets, brackets inside it included. */
function lastBracketed(value: string): string {
  if (!value.endsWith(')')) return '';
  let depth = 0;
  for (let index = value.length - 1; index >= 0; index -= 1) {
    if (value[index] === ')') depth += 1;
    else if (value[index] === '(' && --depth === 0) return value.slice(index + 1, -1).trim();
  }
  return '';
}

function zigbee2mqtt(device: Config): DevicePictureKeys {
  const logo = 'zigbee2mqtt';
  const model = text(device.model);
  if (text(device.manufacturer) === 'Zigbee2MQTT' && NO_PRODUCT.has(model)) return { logo };
  // Since Zigbee2MQTT 2.0 the model has its own field.
  const product = text(device.model_id) || lastBracketed(model);
  return product.length <= 200 && STORABLE.test(product) ? { product, logo } : { logo };
}

function isEspHome(device: Config): boolean {
  const version = text(device.sw_version);
  if (ESPHOME_VERSIONS.some((form) => form.test(version))) return true;
  return COMPILE_TIME.test(version) && ESPHOME_CHIP_MAKERS.has(text(device.manufacturer).toLowerCase());
}

function recognised(group: Group): DevicePictureKeys | null {
  // Another project may add entities to the same device, with a model of its own.
  const zigbee = group.entities.filter(({ origin }) => origin?.name === 'Zigbee2MQTT');
  if (zigbee.length > 0) return zigbee2mqtt(deviceOf(zigbee));
  const device = deviceOf(group.entities);
  if (text(device.manufacturer) === 'Tasmota') return { logo: 'tasmota' };
  return isEspHome(device) ? { logo: 'esphome' } : null;
}

/** The pictures of every group that is recognised. */
export function recognisedPictures(groups: readonly Group[]): Map<Group, DevicePictureKeys> {
  const found = new Map<Group, DevicePictureKeys>();
  for (const group of groups) {
    const picture = recognised(group);
    if (picture) found.set(group, picture);
  }
  // A sub-device of ESPHome says nothing about itself but which device it belongs to.
  for (const group of groups.filter((candidate) => !found.has(candidate))) {
    const device = deviceOf(group.entities);
    const via = text(device.via_device);
    if (!via || text(device.sw_version) || group.entities.some(({ origin }) => origin !== null)) continue;
    const parent = groups.find((candidate) => candidate !== group && candidate.ids.has(via));
    if (parent && found.get(parent)?.logo === 'esphome') found.set(group, { logo: 'esphome' });
  }
  return found;
}
