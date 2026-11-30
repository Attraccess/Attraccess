import type { MqttServerRecord } from '@attraccess/application-models';
import { feedClientId } from '../feed/feed-client-id';

export interface ScadaFeedEndpoint {
  server: Pick<MqttServerRecord, 'name' | 'host' | 'port' | 'clientId'>;
  groupId: string;
  edgeNodeId: string;
}

/** The broker a server connects to. Brokers are told apart by host and port only: an alias is not recognised. */
export const feedBrokerKey = (server: Pick<MqttServerRecord, 'host' | 'port'>): string =>
  `${server.host.trim().toLowerCase()}:${server.port}`;

/** What the person saving the feed settings can do about a conflict. */
const CHOOSE_ANOTHER_EDGE_NODE_ID = 'Choose another edge node ID.';

/**
 * Why a feed cannot run next to the other enabled feeds, or null. On one broker, a second connection with the same
 * client ID throws the first one off, over and over, and two edge nodes with one identity overwrite each other.
 * `hint` ends the message: what the person can do where the change was made.
 */
export function scadaFeedConflict(
  feed: ScadaFeedEndpoint,
  others: ScadaFeedEndpoint[],
  hint = CHOOSE_ANOTHER_EDGE_NODE_ID,
): string | null {
  const broker = feedBrokerKey(feed.server);
  for (const other of others.filter((candidate) => feedBrokerKey(candidate.server) === broker)) {
    const owner = `The SCADA feed of MQTT server "${other.server.name}" already`;
    if (other.groupId === feed.groupId && other.edgeNodeId === feed.edgeNodeId) {
      return `${owner} publishes this group ID and edge node ID to the same broker. ${hint}`;
    }
    const clientId = feedClientId(feed.server, feed.edgeNodeId);
    if (feedClientId(other.server, other.edgeNodeId) === clientId) {
      return `${owner} connects to the same broker with the MQTT client ID "${clientId}". ${hint}`;
    }
  }
  return null;
}
