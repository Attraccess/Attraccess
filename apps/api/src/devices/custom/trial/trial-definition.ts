// Cuts a definition down to what is tried out, so unfinished other parts of the form do not stand in the way.

type Place = (string | number)[];
type Item = Record<string, unknown>;
export type Tried = { list: 'connections' | 'states' | 'events' | 'actions'; key: string };

const itemsOf = (value: unknown): Item[] =>
  Array.isArray(value) ? value.map((item) => (typeof item === 'object' && item !== null ? (item as Item) : {})) : [];

/** The connection a state, event or action goes through. */
const connectionOf = ({ connectionId, source, request }: Item): unknown =>
  connectionId ?? (source as Item | undefined)?.connectionId ?? (request as Item | undefined)?.connectionId;

export interface TrialDefinition {
  definition: Item;
  /** Where something of the cut definition is in the whole one. */
  placeOf(path: Place): Place;
}

/** Null when the definition has nothing with that key. */
export function trialDefinition(given: Item, { list, key }: Tried): TrialDefinition | null {
  const connections = itemsOf(given.connections);
  const items = list === 'connections' ? connections : itemsOf(given[list]);
  const index = items.findIndex((item) => (list === 'connections' ? item.id : item.key) === key);
  if (index < 0) return null;
  const connection =
    list === 'connections' ? index : connections.findIndex(({ id }) => id === (connectionOf(items[index]) ?? ''));
  const definition = {
    // The type decides whether an action needs a confirmation: a lock's does.
    ...(given.type === undefined ? {} : { type: given.type }),
    connections: connection < 0 ? [] : [connections[connection]],
    ...(list === 'connections' ? {} : { [list]: [items[index]] }),
  };
  return {
    definition,
    placeOf: ([first, at, ...rest]) => {
      if (at === undefined) return [first];
      return [first, first === 'connections' ? connection : index, ...rest];
    },
  };
}
