// Finds devices that announce themselves over MQTT for Home Assistant, and makes a definition of each. Adds nothing.
import type { CustomDeviceRecord } from '@attraccess/application-models';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { setTimeout as wait } from 'node:timers/promises';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../../mqtt/mqtt-server-store.port';
import { CustomDeviceService } from '../custom-device.service';
import {
  DEFAULT_PREFIX,
  type DiscoverCustomDevicesDto,
  type DiscoveredDeviceDto,
  type DiscoveredDevicesDto,
} from '../dto/discovery.dto';
import { MqttTopicsService, type TopicMessage } from '../mqtt/mqtt-topics.service';
import { announcedEntities, announcementFilters, type AnnouncedEntity } from './announcement';
import { foundDevice, grouped, type FoundDevice } from './found-device';
import { UNSUPPORTED } from './unsupported';

const NOTES: Readonly<Record<'partly' | 'unsupported', DeviceText>> = {
  partly: {
    en: 'The device or parts of it also use other topics to say whether they are online. Only the topic in the definition is used.',
    de: 'Das Gerät oder Teile davon melden auch über andere Topics, ob sie online sind. Verwendet wird nur das Topic in der Definition.',
  },
  unsupported: {
    en: 'How the device says whether it is online cannot be taken over. Its last values count while the MQTT server is connected.',
    de: 'Wie das Gerät meldet, ob es online ist, lässt sich nicht übernehmen. Seine letzten Werte gelten, solange der MQTT-Server verbunden ist.',
  },
};

@Injectable()
export class CustomDeviceDiscoveryService {
  /** Announcements are kept by the broker and come at once. Shorter in tests. */
  listenMs = 4_000;

  constructor(
    private readonly devices: CustomDeviceService,
    private readonly client: MqttClientService,
    private readonly topics: MqttTopicsService,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
  ) {}

  async discover({
    serverId,
    prefix = DEFAULT_PREFIX,
    language = 'en',
  }: DiscoverCustomDevicesDto): Promise<DiscoveredDevicesDto> {
    if (!(await this.servers.findServer(serverId))) throw new NotFoundException('There is no such MQTT server.');
    try {
      await this.client.connect(serverId, false);
    } catch {
      return { devices: [], reason: 'broker_disconnected' };
    }
    const entities: AnnouncedEntity[] = [];
    for (const { topic, text } of await this.announcements(serverId, prefix)) {
      entities.push(...(announcedEntities(prefix, topic, text) ?? []));
    }
    const added = (await this.devices.records()).filter(({ definition }) => definition.discoveryId !== null);
    const devices = grouped(entities)
      .map((group) => answered(foundDevice(group, serverId, language), serverId, added))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { devices, reason: null };
  }

  /** The last announcement on every topic. */
  private async announcements(serverId: number, prefix: string): Promise<TopicMessage[]> {
    const last = new Map<string, TopicMessage>();
    const hear = (message: TopicMessage) => void last.set(message.topic, message);
    const releases = announcementFilters(prefix).map((filter) => {
      const release = this.topics.listen(serverId, filter, null, hear);
      // Another search may be on its way already.
      for (const message of this.topics.kept(serverId, filter)) hear(message);
      return release;
    });
    try {
      await wait(this.listenMs);
    } finally {
      for (const release of releases) release();
    }
    return [...last.values()];
  }
}

function answered(found: FoundDevice, serverId: number, added: readonly CustomDeviceRecord[]): DiscoveredDeviceDto {
  const { ids, name, model, definition, unsupported, availability } = found;
  const isSame = ({ definition: own }: CustomDeviceRecord) =>
    ids.includes(own.discoveryId ?? '') &&
    own.connections.some((connection) => connection.kind === 'mqtt' && connection.serverId === serverId);
  return {
    discoveryId: ids[0],
    name,
    model,
    definition,
    unsupported: unsupported.map(({ reason, ...entity }) => ({ ...entity, reason: UNSUPPORTED[reason] })),
    notes: availability === 'partly' || availability === 'unsupported' ? [NOTES[availability]] : [],
    alreadyAdded: added.filter(isSame).map((device) => ({ id: device.id, name: device.name })),
  };
}
