import type { MqttServerRecord } from '@attraccess/application-models';
import { ConflictException, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { SCADA_FEED_STORE, type ScadaFeedStore } from '../feed/scada-feed-store.port';
import { findScadaFeedConflict } from './find-scada-feed-conflict';

/** Editing an MQTT server must not make its enabled feed collide with another one, as saving the feed must not. */
@Injectable()
export class ScadaServerEditGuard implements OnModuleInit {
  constructor(
    @Inject(SCADA_FEED_STORE) private readonly feeds: ScadaFeedStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly checks: MqttServerUpdateChecks,
  ) {}

  onModuleInit(): void {
    this.checks.register((next) => this.assertAllowed(next));
  }

  /** Only a change of what tells feeds apart is checked: another edit is never held up. */
  async assertAllowed(next: MqttServerRecord): Promise<void> {
    const feed = await this.feeds.find(next.id);
    if (!feed?.enabled) return;
    const current = await this.servers.findServer(next.id);
    const identity = (server: MqttServerRecord) =>
      JSON.stringify([server.host.trim().toLowerCase(), server.port, server.clientId || null]);
    if (!current || identity(current) === identity(next)) return;
    const conflict = await findScadaFeedConflict(this.feeds, this.servers, next, feed);
    if (conflict) throw new ConflictException(conflict);
  }
}
