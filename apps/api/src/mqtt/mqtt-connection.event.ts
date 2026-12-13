/** The shared connection to a server was made or lost. Retained messages follow the first, for every subscription. */
export class MqttConnectionEvent {
  constructor(
    public readonly serverId: number,
    public readonly connected: boolean,
  ) {}

  static EVENT_NAME = 'mqtt.connection.changed';
}
