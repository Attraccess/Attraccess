// Reads the messages with which devices announce themselves to Home Assistant.
import { expanded, isConfig, type Config } from './abbreviations';

/** One switch, sensor, … as it was announced. */
export interface AnnouncedEntity {
  /** `switch`, `sensor`, … */
  component: string;
  /** Stable for this entity on this broker. */
  id: string;
  /** A short name for keys. */
  objectId: string;
  config: Config;
  device: Config | null;
  /** What made the announcement, such as Zigbee2MQTT. */
  origin: Config | null;
}

/** What a device announcement says once for all its entities. */
const SHARED = [
  'availability',
  'availability_mode',
  'availability_template',
  'availability_topic',
  'command_topic',
  'encoding',
  'payload_available',
  'payload_not_available',
  'qos',
  'state_topic',
] as const;

const textOr = (value: unknown, otherwise: string): string =>
  typeof value === 'string' && value !== '' ? value : otherwise;

/** The topic filters of all announcements under a prefix. */
export const announcementFilters = (prefix: string): string[] => [`${prefix}/+/+/config`, `${prefix}/+/+/+/config`];

function ofDevice(given: Config, root: Config, objectId: string): AnnouncedEntity[] {
  const base = typeof given['~'] === 'string' ? { '~': given['~'] } : {};
  const shared = Object.fromEntries(SHARED.flatMap((key) => (key in root ? [[key, root[key]]] : [])));
  return Object.entries(isConfig(root.components) ? root.components : {}).flatMap(([key, component]) => {
    if (!isConfig(component)) return [];
    const own = expanded({ ...base, ...component });
    // Only the kind is left of an entity the device no longer has.
    if (typeof own.platform !== 'string' || Object.keys(component).length < 2) return [];
    return {
      component: own.platform,
      id: textOr(own.unique_id, `${objectId}/${key}`),
      objectId: key,
      config: { ...shared, ...own },
      device: isConfig(root.device) ? root.device : null,
      origin: isConfig(root.origin) ? root.origin : null,
    };
  });
}

/** The entities of one message; null when it is no announcement that can be read. */
export function announcedEntities(prefix: string, topic: string, text: string): AnnouncedEntity[] | null {
  // An empty message takes an announcement back.
  if (text.trim() === '') return [];
  const levels = topic.slice(prefix.length + 1).split('/');
  const component = levels[0];
  const objectId = levels[levels.length - 2];
  let given: unknown;
  try {
    given = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isConfig(given)) return null;
  // The device has moved on to announcing itself as a whole.
  if (given.migrate_discovery === true) return [];
  const config = expanded(given);
  if (component === 'device') return ofDevice(given, config, objectId);
  const device = isConfig(config.device) ? config.device : null;
  const origin = isConfig(config.origin) ? config.origin : null;
  return [{ component, id: textOr(config.unique_id, levels.slice(0, -1).join('/')), objectId, config, device, origin }];
}
