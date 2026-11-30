import type { MqttServerRecord, ScadaFeedSettings } from '@attraccess/application-models';
import type { MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import type { ScadaFeedStore } from '../feed/scada-feed-store.port';
import { scadaFeedConflict } from './scada-feed-conflict';

/**
 * Why the feed of `server`, with these settings, cannot run next to the other enabled feeds, or null. `hint` ends the
 * message with what the person can do about it (by default: choose another edge node ID).
 */
export async function findScadaFeedConflict(
  feeds: ScadaFeedStore,
  servers: MqttServerStore,
  server: MqttServerRecord,
  settings: Pick<ScadaFeedSettings, 'groupId' | 'edgeNodeId'>,
  hint?: string,
): Promise<string | null> {
  const byId = new Map((await servers.listServers()).map((entry) => [entry.id, entry]));
  const others = (await feeds.listEnabled()).flatMap((feed) => {
    const other = byId.get(feed.mqttServerId);
    return other && other.id !== server.id ? [{ ...feed, server: other }] : [];
  });
  return scadaFeedConflict({ ...settings, server }, others, hint);
}
