import type { MqttDeviceDefinition } from '@attraccess/application-models';
import type { ValueType } from '../../../../mqtt/explorer/payloadValues';

/** A received topic as a part of an MQTT device. */
export type TopicUse = { serverId: number; topic: string; name: string } & (
  { as: 'event' } | { as: 'state'; path: string | null; type: ValueType; unit: string | null }
);

/** The definition of a device that has no topics yet, on this server. */
export const emptyDefinition = (serverId: number): MqttDeviceDefinition => ({
  type: 'other',
  model: null,
  discoveryId: null,
  serverId,
  availability: null,
  states: [],
  events: [],
  actions: [],
});

/** A key as the definition allows it, not taken yet; flows keep it, so it never changes with the name. */
export function newKey(name: string, taken: readonly string[]): string {
  const plain = name.normalize('NFKD').replace(/[^a-zA-Z0-9]+/g, '_');
  const base = plain.replace(/^[^a-zA-Z]+|_+$/g, '').slice(0, 60) || 'value';
  for (let number = 1; ; number += 1) {
    const key = number === 1 ? base : `${base}_${number}`;
    if (!taken.includes(key)) return key;
  }
}

/** Whether a topic of this server can be added to the device: an MQTT device uses one MQTT server. */
export const isOnServer = (definition: Pick<MqttDeviceDefinition, 'serverId'>, serverId: number): boolean =>
  definition.serverId === serverId;

/**
 * Adds the topic as an event or a state and returns its key. A device that has the same one already stays as it is:
 * the same object comes back, so nothing has to be saved.
 */
export function addTopic(
  current: MqttDeviceDefinition,
  use: TopicUse,
): { definition: MqttDeviceDefinition; key: string } {
  if (!isOnServer(current, use.serverId)) {
    throw new Error('An MQTT device uses one MQTT server, and this device uses another one');
  }
  const definition = current;
  const { name, topic } = use;

  if (use.as === 'event') {
    const same = definition.events.find((event) => event.topic === topic && event.match === null);
    if (same) return { definition, key: same.key };
    const key = newKey(
      name,
      definition.events.map((event) => event.key),
    );
    const event = { key, name, topic, qos: null, includeRetained: false, match: null };
    return { definition: { ...definition, events: [...definition.events, event] }, key };
  }

  const same = definition.states.find(
    ({ source, path, type }) => source.topic === topic && (path ?? null) === use.path && type === use.type,
  );
  if (same) return { definition, key: same.key };
  const key = newKey(
    name,
    definition.states.map((state) => state.key),
  );
  const state: MqttDeviceDefinition['states'][number] = {
    key,
    name,
    source: { topic, qos: null, staleAfterMinutes: null },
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
