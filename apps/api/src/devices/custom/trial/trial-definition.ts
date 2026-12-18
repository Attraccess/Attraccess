// Cuts a definition down to what is tried out, so unfinished other parts of the form do not stand in the way.

type Place = (string | number)[];
type Item = Record<string, unknown>;
export type HttpTried = { list: 'connections' | 'states' | 'actions'; key: string };
export type MqttTried = { list: 'states' | 'events' | 'actions'; key: string };

const itemsOf = (value: unknown): Item[] =>
  Array.isArray(value) ? value.map((item) => (typeof item === 'object' && item !== null ? (item as Item) : {})) : [];

/** The connection a state or action of an HTTP device goes through. */
const connectionOf = ({ source, request }: Item): unknown =>
  (source as Item | undefined)?.connectionId ?? (request as Item | undefined)?.connectionId;

const HTTP_FIELDS = ['type', 'model', 'connections', 'states', 'actions'];
const MQTT_FIELDS = ['type', 'model', 'discoveryId', 'serverId', 'availability', 'states', 'events', 'actions'];

/** What the form has beyond the fields of the kind: it stays in the cut definition, so the kind's schema rejects it. */
const foreignOf = (given: Item, fields: string[]): Item =>
  Object.fromEntries(Object.entries(given).filter(([name]) => !fields.includes(name)));

export interface TrialDefinition {
  definition: Item;
  /** Where something of the cut definition is in the whole one. */
  placeOf(path: Place): Place;
}

/** Of an HTTP device. Null when the definition has nothing with that key. */
export function httpTrialDefinition(given: Item, { list, key }: HttpTried): TrialDefinition | null {
  const connections = itemsOf(given.connections);
  const items = list === 'connections' ? connections : itemsOf(given[list]);
  const index = items.findIndex((item) => (list === 'connections' ? item.id : item.key) === key);
  if (index < 0) return null;
  const connection =
    list === 'connections' ? index : connections.findIndex(({ id }) => id === (connectionOf(items[index]) ?? ''));
  const definition = {
    ...foreignOf(given, HTTP_FIELDS),
    // The type decides whether an action needs a confirmation: a lock's does.
    ...(given.type === undefined ? {} : { type: given.type }),
    connections: connection < 0 ? [] : [connections[connection]],
    ...(list === 'connections' ? {} : { [list]: [items[index]] }),
  };
  return {
    definition,
    placeOf: (path) => {
      const [first, , ...rest] = path;
      if (path.length < 2) return path;
      return [first, first === 'connections' ? connection : index, ...rest];
    },
  };
}

/**
 * Of an MQTT device: its server and what is tried, or only its server for `null`. Null when the definition has nothing
 * with that key.
 */
export function mqttTrialDefinition(given: Item, tried: MqttTried | null): TrialDefinition | null {
  const index = tried === null ? 0 : itemsOf(given[tried.list]).findIndex((item) => item.key === tried.key);
  if (index < 0) return null;
  return {
    definition: {
      ...foreignOf(given, MQTT_FIELDS),
      ...(given.type === undefined ? {} : { type: given.type }),
      serverId: given.serverId,
      ...(tried === null ? {} : { [tried.list]: [itemsOf(given[tried.list])[index]] }),
    },
    placeOf: (path) => {
      const [first, , ...rest] = path;
      return path.length < 2 ? path : [first, index, ...rest];
    },
  };
}
