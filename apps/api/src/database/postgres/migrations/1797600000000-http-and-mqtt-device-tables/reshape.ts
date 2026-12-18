// The rows of `custom_device` (the combined shape 1797200000000 writes) as the definitions of an HTTP device or of an
// MQTT device. Local types on purpose: a migration is frozen, so it must not follow the types of the product.

export type Json = Record<string, unknown>;
export type DeviceKind = 'http' | 'mqtt';

export interface Reshaped {
  kind: DeviceKind;
  definition: Json;
}

const list = (value: unknown): Json[] => (Array.isArray(value) ? (value as Json[]) : []);

/** The object without some of its fields. */
const without = (value: Json | undefined, ...fields: string[]): Json => {
  const rest = { ...(value ?? {}) };
  for (const field of fields) delete rest[field];
  return rest;
};

/** What a row is, by its first connection. Without a connection, by what it sends: only HTTP can do that. */
function kindOf(connections: readonly Json[]): DeviceKind {
  return connections[0]?.kind === 'mqtt' ? 'mqtt' : 'http';
}

function http(old: Json): Json {
  const isHttp = (part: Json | undefined) => part?.kind === 'http';
  return {
    type: old.type,
    model: old.model,
    connections: list(old.connections)
      .filter(isHttp)
      .map((connection) => without(connection, 'kind')),
    states: list(old.states)
      .filter(({ source }) => isHttp(source as Json))
      .map((state) => ({ ...state, source: without(state.source as Json, 'kind') })),
    actions: list(old.actions)
      .filter(({ request }) => isHttp(request as Json))
      .map((action) => ({ ...action, request: without(action.request as Json, 'kind') })),
  };
}

function mqtt(old: Json, serverId: number): Json {
  const connections = list(old.connections);
  const ours = new Set(
    connections
      .filter((connection) => connection.kind === 'mqtt' && connection.serverId === serverId)
      .map(({ id }) => id),
  );
  const isOurs = (part: Json | undefined) => part?.kind === 'mqtt' && ours.has(part.connectionId);
  const availability = old.availability as Json | null | undefined;
  return {
    type: old.type,
    model: old.model,
    discoveryId: old.discoveryId ?? null,
    serverId,
    availability: availability && ours.has(availability.connectionId) ? without(availability, 'connectionId') : null,
    states: list(old.states)
      .filter(({ source }) => isOurs(source as Json))
      .map((state) => ({ ...state, source: without(state.source as Json, 'kind', 'connectionId') })),
    events: list(old.events)
      .filter(({ connectionId }) => ours.has(connectionId))
      .map((event) => without(event, 'connectionId')),
    actions: list(old.actions)
      .filter(({ request }) => isOurs(request as Json))
      .map((action) => ({ ...action, request: without(action.request as Json, 'kind', 'connectionId') })),
  };
}

/**
 * The kind of a row and its definition. A row that mixes kinds or MQTT servers (only nightly builds made them) becomes
 * the kind of its first connection, with the first connection's server for MQTT; the rest is dropped.
 */
export function reshape(old: Json): Reshaped {
  const connections = list(old.connections);
  const first = connections[0];
  return kindOf(connections) === 'mqtt'
    ? { kind: 'mqtt', definition: mqtt(old, Number(first.serverId)) }
    : { kind: 'http', definition: http(old) };
}
