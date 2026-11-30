import type { MqttServerRecord } from '@attraccess/application-models';
import { ConflictException, Inject, Injectable, OnModuleInit } from '@nestjs/common';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { SCADA_FEED_STORE, type ScadaFeedStore } from '../feed/scada-feed-store.port';
import { findScadaFeedConflict } from './find-scada-feed-conflict';
import { feedBrokerKey } from './scada-feed-conflict';

/** On the server's page the person changed the connection, not the feed: say where the edge node ID is. */
export const SERVER_EDIT_CONFLICT_HINT =
  "Change the edge node ID in this server's SCADA feed section first, or keep the old host, port and client ID.";

/** What tells the feeds of two servers apart: the broker and the client ID their connections build on. */
const feedIdentity = (server: MqttServerRecord): string =>
  JSON.stringify([feedBrokerKey(server), server.clientId || null]);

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
    if (!current || feedIdentity(current) === feedIdentity(next)) return;
    const conflict = await findScadaFeedConflict(this.feeds, this.servers, next, feed, SERVER_EDIT_CONFLICT_HINT);
    if (conflict) throw new ConflictException(conflict);
  }
}
