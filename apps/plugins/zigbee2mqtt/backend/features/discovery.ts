// Finds installations of Zigbee2MQTT by the `bridge/info` their servers keep.
import type { PluginContext, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { parseJson } from '../z2m/json';
import { readBridgeInfo, readDevices } from '../z2m/messages';
import { baseTopic } from '../z2m/topics';

/** How deep a base topic is looked for. */
const LEVELS = [1, 2, 3, 4, 5];
/** Asked for by its exact name as well: servers such as RabbitMQ replay kept messages only to exact topics. */
const DEFAULT_BASE = 'zigbee2mqtt';

interface FoundBridge {
  mqttServerId: number;
  baseTopic: string;
  version: string;
  /** Null when the server did not replay the list in time. */
  deviceCount: number | null;
}

export interface Discovery {
  found: FoundBridge[];
  /** Servers that could not be asked. */
  unreachable: number[];
}

interface DiscoveryTimings {
  /** How long a server may take to accept the subscriptions before it counts as unreachable. */
  connectMs: number;
  /** How long the kept messages may take to arrive. */
  waitMs: number;
}

async function search(
  context: PluginContext,
  mqttServerId: number,
  { connectMs, waitMs }: DiscoveryTimings,
): Promise<FoundBridge[]> {
  const info = new Map<string, string>();
  const devices = new Map<string, number>();
  const subscriptions: PluginMqttSubscription[] = [];
  const places = [...LEVELS.map((depth) => '+/'.repeat(depth)), `${DEFAULT_BASE}/`];
  const filters = places.flatMap((place) => ['info', 'devices'].map((last) => `${place}bridge/${last}`));
  let over = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  // A server nobody can connect to must not hold up what the others have answered.
  const tooLate = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error('unreachable')), connectMs);
  });
  try {
    const results = await Promise.allSettled(
      filters.map((filter) => {
        const subscribed = context.mqtt.subscribe(mqttServerId, filter, ({ topic, payload }) => {
          const match = /^(.+)\/bridge\/(info|devices)$/.exec(topic);
          const base = match && baseTopic(match[1]);
          if (!base) return;
          if (match[2] === 'info') {
            const version = readBridgeInfo(parseJson(payload))?.version;
            if (version) info.set(base, version);
          } else {
            const list = readDevices(parseJson(payload));
            if (list) devices.set(base, list.length);
          }
        });
        const kept = subscribed.then((subscription) => {
          // Accepted after the search was over.
          if (over) subscription.unsubscribe();
          else subscriptions.push(subscription);
        });
        return Promise.race([kept, tooLate]);
      }),
    );
    if (results.every((result) => result.status === 'rejected')) throw new Error('unreachable');
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  } finally {
    over = true;
    clearTimeout(timer);
    for (const subscription of subscriptions) subscription.unsubscribe();
  }
  return [...info].map(([topic, version]) => ({
    mqttServerId,
    baseTopic: topic,
    version,
    deviceCount: devices.get(topic) ?? null,
  }));
}

export async function discover(
  context: PluginContext,
  serverIds: number[],
  timings: DiscoveryTimings,
): Promise<Discovery> {
  const results = await Promise.allSettled(serverIds.map((id) => search(context, id, timings)));
  return {
    found: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
    unreachable: serverIds.filter((_, index) => results[index].status === 'rejected'),
  };
}
