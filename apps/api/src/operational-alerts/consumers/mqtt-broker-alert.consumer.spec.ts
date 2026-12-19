import { MqttConnectionEvent } from '../../mqtt/mqtt-connection.event';
import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import type { MqttClientService } from '../../mqtt/mqtt-client.service';
import type { MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import type { OperationalAlertService } from '../operational-alert.service';
import { MQTT_DOWN_ALERT_AFTER_MS, MqttBrokerAlertConsumer, mqttAlertKey } from './mqtt-broker-alert.consumer';

describe('MqttBrokerAlertConsumer', () => {
  const alerts = { report: jest.fn(), resolve: jest.fn(), resolveEverywhere: jest.fn() };
  let held: Array<{ serverId: number; connected: boolean }>;
  let servers: { findServer: jest.Mock };
  let consumer: MqttBrokerAlertConsumer;
  let now: number;

  beforeEach(() => {
    jest.clearAllMocks();
    held = [];
    servers = { findServer: jest.fn(async (id: number) => (id === 7 ? { id: 7, name: 'Hall broker' } : null)) };
    consumer = new MqttBrokerAlertConsumer(
      alerts as unknown as OperationalAlertService,
      { heldConnections: () => held } as unknown as MqttClientService,
      servers as unknown as MqttServerStore,
    );
    now = 0;
    consumer.now = () => now;
  });

  it('reports a held connection down for five minutes on this instance, once per five minutes', async () => {
    now = 1_000;
    await consumer.onConnection(new MqttConnectionEvent(7, false));
    held = [{ serverId: 7, connected: false }];
    now = 1_000 + MQTT_DOWN_ALERT_AFTER_MS - 1;
    await consumer.check();
    expect(alerts.report).not.toHaveBeenCalled();

    now = 1_000 + MQTT_DOWN_ALERT_AFTER_MS;
    await consumer.check();
    await consumer.check();
    expect(alerts.report).toHaveBeenCalledTimes(1);
    expect(alerts.report).toHaveBeenCalledWith(
      expect.objectContaining({
        key: 'mqtt.server.unreachable:server:7',
        requiredPermission: 'resources.update',
        link: '/devices/mqtt/servers/7',
        scope: 'instance',
        minOccurrences: 1,
        openAfterMs: 0,
        title: { key: 'mqtt.server.unreachable.title', params: { server: 'Hall broker' } },
        // Since when it is down, so the alert says 5 minutes and not "less than a minute".
        failingSince: new Date(1_000),
      }),
    );
  });

  it('notices a connection that never came up', async () => {
    held = [{ serverId: 7, connected: false }];
    await consumer.check();
    now = MQTT_DOWN_ALERT_AFTER_MS;
    await consumer.check();

    expect(alerts.report).toHaveBeenCalledTimes(1);
  });

  it('resolves this instance when the connection comes back', async () => {
    held = [{ serverId: 7, connected: false }];
    await consumer.check();
    now = MQTT_DOWN_ALERT_AFTER_MS;
    await consumer.check();

    await consumer.onConnection(new MqttConnectionEvent(7, true));

    expect(alerts.resolve).toHaveBeenCalledWith(mqttAlertKey(7));
  });

  it('never raises for a connection dropped on purpose, and clears its part when it was raised', async () => {
    await consumer.onConnection(new MqttConnectionEvent(7, false));
    held = [];
    now = MQTT_DOWN_ALERT_AFTER_MS * 2;
    await consumer.check();
    expect(alerts.report).not.toHaveBeenCalled();

    held = [{ serverId: 7, connected: false }];
    await consumer.check();
    now += MQTT_DOWN_ALERT_AFTER_MS;
    await consumer.check();
    expect(alerts.report).toHaveBeenCalledTimes(1);
    held = [];
    await consumer.check();
    expect(alerts.resolve).toHaveBeenCalledWith(mqttAlertKey(7));
  });

  it('closes the alert everywhere when the server is deleted, not when it is edited', async () => {
    await consumer.onServerChanged(new MqttServerChangedEvent(7));
    expect(alerts.resolveEverywhere).not.toHaveBeenCalled();

    await consumer.onServerChanged(new MqttServerChangedEvent(8));
    expect(alerts.resolveEverywhere).toHaveBeenCalledWith(mqttAlertKey(8));
  });

  it('keeps the alert when the server cannot be looked up after a change', async () => {
    servers.findServer.mockRejectedValueOnce(new Error('connection terminated'));

    await consumer.onServerChanged(new MqttServerChangedEvent(7));

    expect(alerts.resolveEverywhere).not.toHaveBeenCalled();
  });
});
