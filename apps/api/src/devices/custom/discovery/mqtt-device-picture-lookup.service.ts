// MQTT devices that were added before Attraccess kept what they are recognised by: looked up from the announcements the
// broker keeps, in the background, when their server is connected.
import type { MqttDevicePicture } from '@attraccess/application-models';
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../../mqtt/mqtt-connection.event';
import { MqttServerChangedEvent } from '../../../mqtt/mqtt-server-changed.event';
import { DEFAULT_PREFIX } from '../dto/discovery.dto';
import type { MqttDeviceRecord } from '../mqtt-device-store.port';
import { MqttDeviceService } from '../mqtt-device.service';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { heardEntities } from './announcements';
import { grouped, type Group } from './found-device';
import { recognisedPictures } from './recognised-picture';

/** A device that is not recognised stays unknown: a connection that comes and goes must not search for it every time. */
const LOOK_AGAIN_MS = 60 * 60 * 1000;

const isUnknown = ({ definition }: MqttDeviceRecord) => definition.discoveryId !== null && !definition.picture;

@Injectable()
export class MqttDevicePictureLookupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MqttDevicePictureLookupService.name);
  private readonly looking = new Map<number, Promise<void>>();
  private readonly lookedAt = new Map<number, number>();
  private stopped = false;
  /** Announcements are kept by the broker and come at once. Shorter in tests. */
  listenMs = 4_000;

  constructor(
    private readonly devices: MqttDeviceService,
    private readonly client: MqttClientService,
    private readonly topics: MqttTopicsService,
  ) {}

  onApplicationBootstrap(): void {
    // Not awaited: a server that does not answer must not hold up the start.
    void this.start().catch((error) => this.logger.warn(`MQTT devices could not be looked up: ${error}`));
  }

  onModuleDestroy(): void {
    this.stopped = true;
  }

  private async start(): Promise<void> {
    const servers = new Set(
      (await this.devices.records()).filter(isUnknown).map((device) => device.definition.serverId),
    );
    for (const serverId of servers) {
      if (this.client.isConnected(serverId)) void this.lookUp(serverId);
      // A connection made later is told by the event below.
      else void this.client.connect(serverId).catch(() => undefined);
    }
  }

  @OnEvent(MqttConnectionEvent.EVENT_NAME)
  async connectionChanged({ serverId, connected }: MqttConnectionEvent): Promise<void> {
    const lookedAt = this.lookedAt.get(serverId);
    if (!connected || (lookedAt !== undefined && Date.now() - lookedAt < LOOK_AGAIN_MS)) return;
    await this.lookUp(serverId);
  }

  /** It may be another broker now. */
  @OnEvent(MqttServerChangedEvent.EVENT_NAME)
  serverChanged({ serverId }: MqttServerChangedEvent): void {
    this.lookedAt.delete(serverId);
  }

  lookUp(serverId: number): Promise<void> {
    const known = this.looking.get(serverId);
    if (known) return known;
    const work = this.search(serverId)
      .catch((error) => this.logger.warn(`MQTT server ${serverId} could not be searched: ${error}`))
      .finally(() => this.looking.delete(serverId));
    this.looking.set(serverId, work);
    return work;
  }

  private async unknownOn(serverId: number): Promise<MqttDeviceRecord[]> {
    return (await this.devices.records()).filter(
      (device) => isUnknown(device) && device.definition.serverId === serverId,
    );
  }

  private async search(serverId: number): Promise<void> {
    if (this.stopped || (await this.unknownOn(serverId)).length === 0) return;
    const groups = grouped(await heardEntities(this.topics, serverId, DEFAULT_PREFIX, this.listenMs));
    if (this.stopped) return;
    await this.remember(serverId, recognisedPictures(groups), await this.unknownOn(serverId));
    // The next connection looks again when this one was lost, as that may not be all, and when nothing was announced yet.
    if (groups.length > 0 && this.client.isConnected(serverId)) this.lookedAt.set(serverId, Date.now());
  }

  /** Gives every one of the devices that is among the announced ones what it is recognised by. */
  async remember(
    serverId: number,
    recognised: ReadonlyMap<Group, MqttDevicePicture>,
    devices: readonly MqttDeviceRecord[],
  ): Promise<void> {
    for (const [group, picture] of recognised) {
      for (const { id, definition } of devices) {
        const { discoveryId, picture: known } = definition;
        if (definition.serverId !== serverId || !discoveryId || !group.ids.has(discoveryId)) continue;
        if (known?.logo === picture.logo) continue;
        // One that cannot be stored must not keep the others from theirs.
        await this.devices
          .setPicture(id, picture)
          .catch((error) => this.logger.warn(`The picture of MQTT device ${id} could not be remembered: ${error}`));
      }
    }
  }
}
