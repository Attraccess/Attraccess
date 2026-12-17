// Cuts the definition of one device into devices that are HTTP only or MQTT only (one MQTT server each). Plain data in,
// plain data out: nothing is decrypted, so secrets travel as they are stored.
export type Json = Record<string, unknown>;
export type DeviceKind = 'http' | 'mqtt';

export interface StoredDefinition extends Json {
  connections: Json[];
  availability: Json | null;
  states: Json[];
  events: Json[];
  actions: Json[];
}

/** One device that results. */
export interface Unit {
  kind: DeviceKind;
  /** The MQTT server of an MQTT device. */
  serverId: number | null;
  definition: StoredDefinition;
  /** The keys that went into it, for the flow nodes that name them. */
  states: Set<string>;
  events: Set<string>;
  actions: Set<string>;
  /** What decides which device keeps the ID: states and actions. */
  weight: number;
}

const HTTP = 'http';
const mqttKey = (serverId: unknown) => `mqtt:${String(serverId)}`;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);
const objectOf = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});

/** The parts of the stored definition that are lists. */
function normalized(definition: Json): StoredDefinition {
  return {
    ...definition,
    connections: list(definition.connections),
    availability: definition.availability ? objectOf(definition.availability) : null,
    states: list(definition.states),
    events: list(definition.events),
    actions: list(definition.actions),
  };
}

/** The devices a definition becomes: one when it is HTTP only or uses one MQTT server only. HTTP comes first. */
export function splitDefinition(stored: Json): Unit[] {
  const definition = normalized(stored);
  const connections = new Map(definition.connections.map((connection) => [text(connection.id), connection]));
  const mqttServers = definition.connections.filter(({ kind }) => kind === 'mqtt');
  /** The first connection to a server stands for all that go to it. */
  const canonical = new Map<number, string>();
  for (const { id, serverId } of mqttServers)
    if (!canonical.has(Number(serverId))) canonical.set(Number(serverId), text(id));

  const bucketOfConnection = (id: unknown): string => {
    const connection = connections.get(text(id));
    return connection?.kind === 'mqtt'
      ? mqttKey(connection.serverId)
      : connection?.kind === HTTP
        ? HTTP
        : mqttKey('none');
  };
  const buckets = new Map<string, { states: Json[]; events: Json[]; actions: Json[]; availability: Json | null }>();
  const bucket = (key: string) => {
    const found = buckets.get(key) ?? { states: [], events: [], actions: [], availability: null };
    buckets.set(key, found);
    return found;
  };
  for (const state of definition.states) {
    const source = objectOf(state.source);
    bucket(source.kind === HTTP ? HTTP : bucketOfConnection(source.connectionId)).states.push(state);
  }
  for (const action of definition.actions) {
    const request = objectOf(action.request);
    bucket(request.kind === HTTP ? HTTP : bucketOfConnection(request.connectionId)).actions.push(action);
  }
  for (const event of definition.events) bucket(bucketOfConnection(event.connectionId)).events.push(event);
  if (definition.availability)
    bucket(bucketOfConnection(definition.availability.connectionId)).availability = definition.availability;

  if (buckets.size === 0) {
    // Nothing is defined yet: the connections say what the device is.
    const [first] = mqttServers;
    const isMqtt = first !== undefined && !definition.connections.some(({ kind }) => kind === HTTP);
    bucket(isMqtt ? mqttKey(first.serverId) : HTTP);
  }

  const order = [...buckets.keys()].sort((a, b) => {
    if (a === HTTP || b === HTTP) return a === HTTP ? -1 : 1;
    return a.localeCompare(b, 'en', { numeric: true });
  });
  return order.map((key): Unit => {
    const own = bucket(key);
    const isHttp = key === HTTP;
    const parsed = isHttp ? Number.NaN : Number(key.slice('mqtt:'.length));
    const serverId = Number.isNaN(parsed) ? null : parsed;
    const server = (serverId !== null && canonical.get(serverId)) || null;
    const toServer = (item: Json, place: 'self' | 'source' | 'request'): Json => {
      if (isHttp || server === null) return item;
      if (place === 'self') return { ...item, connectionId: server };
      return { ...item, [place]: { ...objectOf(item[place]), connectionId: server } };
    };
    const unit: StoredDefinition = {
      ...definition,
      discoveryId: isHttp ? null : (definition.discoveryId ?? null),
      connections: isHttp
        ? definition.connections.filter(({ kind }) => kind === HTTP)
        : definition.connections.filter(({ id }) => id === server),
      availability: own.availability && toServer(own.availability, 'self'),
      states: own.states.map((state) => toServer(state, 'source')),
      events: own.events.map((event) => toServer(event, 'self')),
      actions: own.actions.map((action) => toServer(action, 'request')),
    };
    return {
      kind: isHttp ? 'http' : 'mqtt',
      serverId,
      definition: unit,
      states: new Set(own.states.map(({ key }) => text(key))),
      events: new Set(own.events.map(({ key }) => text(key))),
      actions: new Set(own.actions.map(({ key }) => text(key))),
      weight: own.states.length + own.actions.length,
    };
  });
}

/** The unit that keeps the ID of the device: the one with most states and actions, the HTTP one when it is a tie. */
export function keeperOf(units: readonly Unit[]): number {
  let keeper = 0;
  units.forEach(({ weight }, index) => {
    if (weight > units[keeper].weight) keeper = index;
  });
  return keeper;
}
