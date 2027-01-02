// Which logo an announced device gets, from how the projects announce themselves. Nothing is guessed: a
// device that is not recognised gets none.
import type { MqttDevicePicture } from '@attraccess/application-models';
import type { Config } from './abbreviations';
import type { Group } from './found-device';

/** Who ESPHome names as manufacturer of a device without a project. */
const ESPHOME_CHIP_MAKERS = new Set(['espressif', 'raspberry pi', 'beken', 'realtek', 'host']);
/** `2025.1.0 (ESPHome 2025.1.0)` with a project, `… (config hash 0x1a2b3c4d)` and `esphome v2023.1.0 …` without. */
const ESPHOME_VERSIONS = [/\(ESPHome [^()]+\)$/, /^\S+ \(config hash 0x[0-9a-f]{8}\)$/, /^esphome v\d/];
/** `2025.1.0 (Jan  1 2025, 12:00:00)` or `(2025-01-01 12:00:00 +0100)`: only with a chip maker does it say ESPHome. */
const COMPILE_TIME =
  /^\d{4}\.\d+\.\S+ \((?:[A-Z][a-z]{2} [ \d]\d \d{4}, \d\d:\d\d:\d\d|\d{4}-\d\d-\d\d \d\d:\d\d:\d\d(?: [+-]\d{4})?)\)$/;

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

function isEspHome(device: Config): boolean {
  const version = text(device.sw_version);
  if (ESPHOME_VERSIONS.some((form) => form.test(version))) return true;
  return COMPILE_TIME.test(version) && ESPHOME_CHIP_MAKERS.has(text(device.manufacturer).toLowerCase());
}

function recognised(group: Group): MqttDevicePicture | null {
  // Another project may add entities to the same device.
  if (group.entities.some(({ origin }) => origin?.name === 'Zigbee2MQTT')) return { logo: 'zigbee2mqtt' };
  const device = deviceOf(group.entities);
  if (text(device.manufacturer) === 'Tasmota') return { logo: 'tasmota' };
  return isEspHome(device) ? { logo: 'esphome' } : null;
}

/** The logo of every group that is recognised. */
export function recognisedPictures(groups: readonly Group[]): Map<Group, MqttDevicePicture> {
  const found = new Map<Group, MqttDevicePicture>();
  for (const group of groups) {
    const picture = recognised(group);
    if (picture) found.set(group, picture);
  }
  const groupOf = new Map(groups.flatMap((group) => [...group.ids].map((id) => [id, group] as const)));
  // A sub-device of ESPHome says nothing about itself but which device it belongs to.
  for (const group of groups.filter((candidate) => !found.has(candidate))) {
    const device = deviceOf(group.entities);
    const via = text(device.via_device);
    if (!via || text(device.sw_version) || group.entities.some(({ origin }) => origin !== null)) continue;
    const parent = groupOf.get(via);
    if (parent && found.get(parent)?.logo === 'esphome') found.set(group, { logo: 'esphome' });
  }
  return found;
}
