/**
 * How Attraccess chooses the client ID of its connection (ATT-1675); a "server" is one running API instance.
 * `automatic`: random per start. `shared`: the entered ID on every server. `per_server`: one ID per server name.
 * `with_server_name`: the entered ID with the server's name before or after it.
 */
export const MQTT_CLIENT_ID_MODES = ['automatic', 'shared', 'per_server', 'with_server_name'] as const;
export type MqttClientIdMode = (typeof MQTT_CLIENT_ID_MODES)[number];

/** Where the server's name goes in mode `with_server_name`. */
export const MQTT_CLIENT_ID_NAME_POSITIONS = ['before', 'after'] as const;
export type MqttClientIdNamePosition = (typeof MQTT_CLIENT_ID_NAME_POSITIONS)[number];

/** The client ID in mode `with_server_name`; the web form previews it, so an administrator can allow it at the broker. */
export function mqttClientIdWithServerName(
  clientId: string,
  serverName: string,
  position: `${MqttClientIdNamePosition}`,
): string {
  return position === 'before' ? `${serverName}-${clientId}` : `${clientId}-${serverName}`;
}

/** The client ID of one server in mode `per_server`. */
export interface MqttServerClientId {
  serverName: string;
  clientId: string;
}

/** A configured MQTT broker connection. The password is stored encrypted; consumers decrypt it themselves. */
export interface MqttServerRecord {
  id: number;
  name: string;
  host: string;
  port: number;
  username: string | null;
  password: string | null;
  clientIdMode: MqttClientIdMode;
  /** The entered ID; null in the modes `automatic` and `per_server`. */
  clientId: string | null;
  clientIdNamePosition: MqttClientIdNamePosition;
  /** The list of mode `per_server`; empty in the other modes. */
  clientIdsByServer: MqttServerClientId[];
  useTls: boolean;
  caCert: string | null;
  tlsInsecure: boolean;
  tlsServername: string | null;
  defaultPublishQos: number;
  defaultPublishRetain: boolean;
  defaultSubscribeQos: number;
  createdAt: Date;
  updatedAt: Date;
}

/** The settings a new server is created with; omitted fields get the stored defaults. */
export interface NewMqttServer {
  name: string;
  host: string;
  port: number;
  username?: string | null;
  password?: string | null;
  clientIdMode?: MqttClientIdMode;
  clientId?: string | null;
  clientIdNamePosition?: MqttClientIdNamePosition;
  clientIdsByServer?: MqttServerClientId[];
  useTls?: boolean;
  caCert?: string | null;
  tlsInsecure?: boolean;
  tlsServername?: string | null;
  defaultPublishQos?: number;
  defaultPublishRetain?: boolean;
  defaultSubscribeQos?: number;
}

/** Fields of a server that may be changed; undefined fields stay as they are. */
export type MqttServerChanges = Partial<NewMqttServer>;
