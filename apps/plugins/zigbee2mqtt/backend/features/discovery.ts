// Finds installations of Zigbee2MQTT by the `bridge/info` their servers keep.
import type { PluginContext, PluginMqttSubscription } from '@attraccess/plugins-backend-sdk';
import { parseJson } from '../z2m/json';
import { readBridgeInfo, readDevices } from '../z2m/messages';
import { baseTopic } from '../z2m/topics';

/** How deep a base topic is looked for. */
const LEVELS = [1, 2, 3, 4, 5];

export interface FoundBridge {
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

async function search(context: PluginContext, mqttServerId: number, waitMs: number): Promise<FoundBridge[]> {
  const info = new Map<string, string>();
  const devices = new Map<string, number>();
  const subscriptions: PluginMqttSubscription[] = [];
  const filters = LEVELS.flatMap((depth) => ['info', 'devices'].map((last) => `${'+/'.repeat(depth)}bridge/${last}`));
  try {
    const results = await Promise.allSettled(
      filters.map(async (filter) => {
        const subscription = await context.mqtt.subscribe(mqttServerId, filter, ({ topic, payload }) => {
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
        subscriptions.push(subscription);
      }),
    );
    if (results.every((result) => result.status === 'rejected')) throw new Error('unreachable');
    await new Promise((resolve) => setTimeout(resolve, waitMs));
  } finally {
    for (const subscription of subscriptions) subscription.unsubscribe();
  }
  return [...info].map(([topic, version]) => ({
    mqttServerId,
    baseTopic: topic,
    version,
    deviceCount: devices.get(topic) ?? null,
  }));
}

export async function discover(context: PluginContext, serverIds: number[], waitMs: number): Promise<Discovery> {
  const results = await Promise.allSettled(serverIds.map((id) => search(context, id, waitMs)));
  return {
    found: results.flatMap((result) => (result.status === 'fulfilled' ? result.value : [])),
    unreachable: serverIds.filter((_, index) => results[index].status === 'rejected'),
  };
}
