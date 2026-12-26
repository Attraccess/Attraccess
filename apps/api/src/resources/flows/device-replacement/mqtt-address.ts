// Whether a device somebody defined by hand listens or writes where another provider says one of its devices is. A match
// is a guess for a person to confirm, never a reason to change anything by itself.
import type { MqttDeviceDefinition } from '@attraccess/application-models';

export interface MqttAddress {
  serverId: number;
  topic: string;
}

function topicsOf({ states, events, actions, availability }: MqttDeviceDefinition): Set<string> {
  return new Set([
    ...states.map(({ source }) => source.topic),
    ...events.map(({ topic }) => topic),
    ...actions.map(({ request }) => request.topic),
    ...(availability ? [availability.topic] : []),
  ]);
}

/** Whether the definition listens or writes anywhere at the device of that address. */
export const usesAddress = (definition: MqttDeviceDefinition, { serverId, topic }: MqttAddress): boolean =>
  definition.serverId === serverId && [...topicsOf(definition)].some((used) => `${used}/`.startsWith(`${topic}/`));

const keyOf = ({ serverId, topic }: MqttAddress) => `${serverId} ${topic}`;

/**
 * Finds the one device whose address a definition uses, with the topic that says so. Null when none does, or when its
 * topics belong to several. A name may contain "/", so of nested addresses the longest one counts for a topic.
 */
export function deviceFinder<T extends { address: MqttAddress }>(devices: readonly T[]) {
  // Looked up level by level: an installation can have hundreds of both kinds.
  const byAddress = new Map<string, T>();
  for (const device of devices) if (!byAddress.has(keyOf(device.address))) byAddress.set(keyOf(device.address), device);
  const nearest = (serverId: number, topic: string): T | undefined => {
    for (let at = topic; at; at = at.slice(0, Math.max(0, at.lastIndexOf('/')))) {
      const device = byAddress.get(keyOf({ serverId, topic: at }));
      if (device) return device;
    }
    return undefined;
  };
  return (definition: MqttDeviceDefinition): { device: T; topic: string } | null => {
    const found = new Set<T>();
    for (const topic of topicsOf(definition)) {
      const device = nearest(definition.serverId, topic);
      if (device) found.add(device);
    }
    const [only, ...others] = [...found];
    return only && others.length === 0 ? { device: only, topic: only.address.topic } : null;
  };
}
