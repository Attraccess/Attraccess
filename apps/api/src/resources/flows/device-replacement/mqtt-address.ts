// Whether a device somebody defined by hand listens or writes where another provider says one of its devices is. A match
// is a guess for a person to confirm, never a reason to change anything by itself.
import type { MqttDeviceDefinition } from '@attraccess/application-models';

export interface MqttAddress {
  serverId: number;
  topic: string;
}

function topicsOf({ states, events, actions, availability }: MqttDeviceDefinition): string[] {
  return [
    ...states.map(({ source }) => source.topic),
    ...events.map(({ topic }) => topic),
    ...actions.map(({ request }) => request.topic),
    ...(availability ? [availability.topic] : []),
  ];
}

const isAt = (topic: string, address: string) => topic === address || topic.startsWith(`${address}/`);

/**
 * The one device whose address the definition uses, with the topic that says so. Null when none does, or when its topics
 * belong to several. A name may contain "/", so of nested addresses the longest one counts for a topic.
 */
export function deviceAt<T extends { address: MqttAddress }>(
  definition: MqttDeviceDefinition,
  devices: readonly T[],
): { device: T; topic: string } | null {
  const near = devices.filter(({ address }) => address.serverId === definition.serverId);
  const found = new Map<T, string>();
  for (const topic of topicsOf(definition)) {
    const [best] = near
      .filter(({ address }) => isAt(topic, address.topic))
      .sort((a, b) => b.address.topic.length - a.address.topic.length);
    if (best) found.set(best, best.address.topic);
  }
  const [only, ...others] = [...found];
  return only && others.length === 0 ? { device: only[0], topic: only[1] } : null;
}
