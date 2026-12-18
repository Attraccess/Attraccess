import type { CustomDeviceDefinition } from '@attraccess/application-models';
import type { ValueType } from '../../../../mqtt/explorer/payloadValues';

/** A received topic as a part of an MQTT device. */
export type TopicUse = { serverId: number; topic: string; name: string } & (
  { as: 'event' } | { as: 'state'; path: string | null; type: ValueType; unit: string | null }
);

export const EMPTY_DEFINITION: CustomDeviceDefinition = {
  type: 'other',
  model: null,
  discoveryId: null,
  connections: [],
  availability: null,
  states: [],
  events: [],
  actions: [],
};

/** A key as the definition allows it, not taken yet; flows keep it, so it never changes with the name. */
export function newKey(name: string, taken: readonly string[]): string {
  const plain = name.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '_');
  const base = plain.replace(/^[^a-zA-Z]+|_+$/g, '').slice(0, 60) || 'value';
  for (let number = 1; ; number += 1) {
    const key = number === 1 ? base : `${base}_${number}`;
    if (!taken.includes(key)) return key;
  }
}

/** The MQTT server an MQTT device is connected to; null while it has none. */
function serverOf(definition: Pick<CustomDeviceDefinition, 'connections'>): number | null {
  const connection = definition.connections.find((entry) => entry.kind === 'mqtt');
  return connection?.kind === 'mqtt' ? connection.serverId : null;
}

/** Whether a topic of this server can be added to the device: an MQTT device uses one MQTT server. */
export const isOnServer = (definition: Pick<CustomDeviceDefinition, 'connections'>, serverId: number): boolean =>
  serverOf(definition) === serverId;

function withServer(definition: CustomDeviceDefinition, serverId: number) {
  const existing = definition.connections.find((entry) => entry.kind === 'mqtt');
  if (existing && serverOf(definition) !== serverId) {
    throw new Error('An MQTT device uses one MQTT server, and this device uses another one');
  }
  if (existing) return { definition, connectionId: existing.id };
  const connectionId = newKey(
    'mqtt',
    definition.connections.map(({ id }) => id),
  );
  const connections = [...definition.connections, { id: connectionId, kind: 'mqtt' as const, serverId }];
  return { definition: { ...definition, connections }, connectionId };
}

/**
 * Adds the topic as an event or a state and returns its key. A device that has the same one already stays as it is:
 * the same object comes back, so nothing has to be saved.
 */
export function addTopic(
  current: CustomDeviceDefinition,
  use: TopicUse,
): { definition: CustomDeviceDefinition; key: string } {
  const { definition, connectionId } = withServer(current, use.serverId);
  const { name, topic } = use;

  if (use.as === 'event') {
    const same = definition.events.find(
      (event) => event.connectionId === connectionId && event.topic === topic && event.match === null,
    );
    if (same) return { definition, key: same.key };
    const key = newKey(
      name,
      definition.events.map((event) => event.key),
    );
    const event = { key, name, connectionId, topic, qos: null, includeRetained: false, match: null };
    return { definition: { ...definition, events: [...definition.events, event] }, key };
  }

  const same = definition.states.find(
    ({ source, path, type }) =>
      source.kind === 'mqtt' &&
      source.connectionId === connectionId &&
      source.topic === topic &&
      (path ?? null) === use.path &&
      type === use.type,
  );
  if (same) return { definition, key: same.key };
  const key = newKey(
    name,
    definition.states.map((state) => state.key),
  );
  const state: CustomDeviceDefinition['states'][number] = {
    key,
    name,
    source: { kind: 'mqtt', connectionId, topic, qos: null, staleAfterMinutes: null },
    path: use.path,
    type: use.type,
    unit: use.type === 'number' ? use.unit : null,
    factor: null,
    onValue: null,
    offValue: null,
    options: [],
    cumulative: false,
  };
  return { definition: { ...definition, states: [...definition.states, state] }, key };
}
