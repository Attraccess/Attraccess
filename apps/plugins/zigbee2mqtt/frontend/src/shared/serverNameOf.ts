import type { Bridge } from '../api';

/** What the MQTT server of a connection is called. */
export const serverNameOf = ({ mqttServerId, mqttServerName }: Bridge) => mqttServerName ?? `#${mqttServerId}`;
