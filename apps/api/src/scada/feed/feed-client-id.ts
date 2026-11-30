import type { MqttServerRecord } from '@attraccess/application-models';

/** The MQTT client ID of a feed's own connection. A broker keeps one connection per client ID. */
export const feedClientId = (server: Pick<MqttServerRecord, 'clientId'>, edgeNodeId: string): string =>
  `${server.clientId || 'attraccess'}-spb-${edgeNodeId}`;
