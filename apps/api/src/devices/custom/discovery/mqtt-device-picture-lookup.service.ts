// MQTT devices that were added before Attraccess kept what they are recognised by: looked up from the announcements the
// broker keeps, in the background, when their server is connected.
import { Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { OnEvent } from '@nestjs/event-emitter';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MqttConnectionEvent } from '../../../mqtt/mqtt-connection.event';
import { DEFAULT_PREFIX } from '../dto/discovery.dto';
import type { MqttDeviceRecord } from '../mqtt-device-store.port';
import { MqttDeviceService } from '../mqtt-device.service';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { heardEntities } from './announcements';
import { grouped, type Group } from './found-device';
import { recognisedPictures } from './recognised-picture';

const isUnknown = ({ definition }: MqttDeviceRecord) => definition.discoveryId !== null && !definition.picture;

@Injectable()
export class MqttDevicePictureLookupService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger(MqttDevicePictureLookupService.name);
  private readonly looking = new Map<number, Promise<void>>();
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
    if (connected) await this.lookUp(serverId);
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
    await this.remember(serverId, groups, await this.unknownOn(serverId));
  }

  /** Gives every one of the devices that is among the announced ones what it is recognised by. */
  async remember(serverId: number, groups: readonly Group[], devices: readonly MqttDeviceRecord[]): Promise<void> {
    for (const [group, picture] of recognisedPictures(groups)) {
      for (const { id, definition } of devices) {
        const { discoveryId, picture: known } = definition;
        if (definition.serverId !== serverId || !discoveryId || !group.ids.has(discoveryId)) continue;
        if (known?.product === picture.product && known?.logo === picture.logo) continue;
        await this.devices.setPicture(id, picture);
      }
    }
  }
}
