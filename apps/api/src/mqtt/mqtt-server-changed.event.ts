/** A server's connection settings changed or it was deleted, on any API instance, or its connection was refreshed here. */
export class MqttServerChangedEvent {
  constructor(public readonly serverId: number) {}

  static EVENT_NAME = 'mqtt.server.changed';
}
