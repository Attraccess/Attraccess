import { Inject, Injectable, Logger } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { Interval } from '@nestjs/schedule';
import { MqttClientService } from '../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../mqtt/mqtt-connection.event';
import { MqttServerChangedEvent } from '../../mqtt/mqtt-server-changed.event';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { OperationalAlertService } from '../operational-alert.service';

export const mqttAlertKey = (serverId: number) => `mqtt.server.unreachable:server:${serverId}`;
/** A held broker connection down this long on an instance raises the alert. */
export const MQTT_DOWN_ALERT_AFTER_MS = 5 * 60_000;
/** While still down, the report is repeated this often (keeps this instance in the alert's failing set). */
const REPORT_AGAIN_AFTER_MS = 5 * 60_000;

/**
 * MQTT brokers (ATT-1164): a connection this instance keeps up (it holds it and keeps reconnecting) that has been
 * down for five minutes raises an instance-scoped alert to `resources.update` holders. Reconnecting clears this
 * instance's part; a connection dropped on purpose (server deleted or no longer used) is not held, so it never
 * raises and clears it; deleting the server closes the alert everywhere.
 */
@Injectable()
export class MqttBrokerAlertConsumer {
  private readonly logger = new Logger(MqttBrokerAlertConsumer.name);
  /** Server id → since when its held connection is down on this instance. */
  private readonly downSince = new Map<number, number>();
  /** Server id → when this instance last reported it. */
  private readonly reported = new Map<number, number>();
  /** Overridable in tests. */
  now: () => number = () => Date.now();

  constructor(
    private readonly alerts: OperationalAlertService,
    private readonly mqtt: MqttClientService,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
  ) {}

  @OnEvent(MqttConnectionEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onConnection(event: MqttConnectionEvent): Promise<void> {
    if (event.connected) {
      await this.recovered(event.serverId);
    } else if (!this.downSince.has(event.serverId)) {
      this.downSince.set(event.serverId, this.now());
    }
  }

  @OnEvent(MqttServerChangedEvent.EVENT_NAME, { async: true, suppressErrors: true })
  async onServerChanged(event: MqttServerChangedEvent): Promise<void> {
    let server: unknown;
    try {
      server = await this.servers.findServer(event.serverId);
    } catch (error) {
      // Not known to be deleted: the alert stays as it is, the next check decides.
      this.logger.warn(`MQTT server ${event.serverId} could not be looked up: ${(error as Error).message}`);
      return;
    }
    if (server) return;
    this.downSince.delete(event.serverId);
    this.reported.delete(event.serverId);
    await this.alerts.resolveEverywhere(mqttAlertKey(event.serverId));
  }

  /** Every 30 seconds: what is held and down, what recovered and what is no longer held. */
  @Interval(30_000)
  async check(): Promise<void> {
    try {
      const now = this.now();
      const held = new Map(this.mqtt.heldConnections().map(({ serverId, connected }) => [serverId, connected]));
      for (const serverId of [...this.downSince.keys(), ...this.reported.keys()]) {
        if (!held.has(serverId)) await this.recovered(serverId);
      }
      for (const [serverId, connected] of held) {
        if (connected) {
          if (this.downSince.has(serverId) || this.reported.has(serverId)) await this.recovered(serverId);
          continue;
        }
        const since = this.downSince.get(serverId) ?? now;
        this.downSince.set(serverId, since);
        if (now - since < MQTT_DOWN_ALERT_AFTER_MS) continue;
        const lastReport = this.reported.get(serverId);
        if (lastReport !== undefined && now - lastReport < REPORT_AGAIN_AFTER_MS) continue;
        await this.report(serverId, since);
      }
    } catch (error) {
      this.logger.warn(`MQTT broker alert check failed: ${(error as Error).message}`);
    }
  }

  private async report(serverId: number, downSince: number): Promise<void> {
    const server = await this.servers.findServer(serverId);
    if (!server) return;
    this.reported.set(serverId, this.now());
    await this.alerts.report({
      key: mqttAlertKey(serverId),
      severity: 'critical',
      title: { key: 'mqtt.server.unreachable.title', params: { server: server.name } },
      body: { key: 'mqtt.server.unreachable.body', params: { server: server.name } },
      requiredPermission: 'resources.update',
      link: `/devices/mqtt/servers/${serverId}`,
      minOccurrences: 1,
      openAfterMs: 0,
      scope: 'instance',
      // The alert says how long the broker has been down, not how long since the 5 minutes ran out.
      failingSince: new Date(downSince),
    });
  }

  private async recovered(serverId: number): Promise<void> {
    this.downSince.delete(serverId);
    if (!this.reported.delete(serverId)) return;
    await this.alerts.resolve(mqttAlertKey(serverId));
  }
}
