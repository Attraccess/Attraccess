import type { MqttServerRecord } from '@attraccess/application-models';
import { feedClientId } from '../feed/feed-client-id';

export interface ScadaFeedEndpoint {
  server: Pick<MqttServerRecord, 'name' | 'host' | 'port' | 'clientId'>;
  groupId: string;
  edgeNodeId: string;
}

const broker = ({ server }: ScadaFeedEndpoint): string => `${server.host.trim().toLowerCase()}:${server.port}`;

/**
 * Why a feed cannot run next to the other enabled feeds, or null. On one broker, a second connection with the same
 * client ID throws the first one off, over and over, and two edge nodes with one identity overwrite each other.
 * Brokers are told apart by host and port only: an alias of the same broker is not recognised.
 */
export function scadaFeedConflict(feed: ScadaFeedEndpoint, others: ScadaFeedEndpoint[]): string | null {
  for (const other of others.filter((candidate) => broker(candidate) === broker(feed))) {
    const owner = `The SCADA feed of MQTT server "${other.server.name}" already`;
    if (other.groupId === feed.groupId && other.edgeNodeId === feed.edgeNodeId) {
      return `${owner} publishes this group ID and edge node ID to the same broker. Choose another edge node ID.`;
    }
    const clientId = feedClientId(feed.server, feed.edgeNodeId);
    if (feedClientId(other.server, other.edgeNodeId) === clientId) {
      return `${owner} connects to the same broker with the MQTT client ID "${clientId}". Choose another edge node ID.`;
    }
  }
  return null;
}
