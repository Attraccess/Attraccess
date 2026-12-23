// Finds devices that announce themselves over MQTT for Home Assistant, on every MQTT server, and makes a definition of
// each. Adds nothing.
import { MQTT_DEVICE_PROVIDER, type MqttServerRecord } from '@attraccess/application-models';
import type { DeviceText } from '@attraccess/plugins-backend-sdk';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { setTimeout as wait } from 'node:timers/promises';
import { MqttClientService } from '../../../mqtt/mqtt-client.service';
import { DevicePictureService } from '../../pictures/device-picture.service';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../../mqtt/mqtt-server-store.port';
import type { MqttDeviceRecord } from '../mqtt-device-store.port';
import { MqttDeviceService } from '../mqtt-device.service';
import {
  DEFAULT_PREFIX,
  type DiscoverMqttDevicesDto,
  type DiscoveredDeviceDto,
  type DiscoveredDevicesDto,
  type DiscoveredServerDto,
} from '../dto/discovery.dto';
import { MqttTopicsService } from '../mqtt/mqtt-topics.service';
import { heardEntities } from './announcements';
import { MqttDevicePictureLookupService } from './mqtt-device-picture-lookup.service';
import { recognisedPictures } from './recognised-picture';
import { foundDevice, grouped, type FoundDevice } from './found-device';
import { UNSUPPORTED } from './unsupported';
import type { Language } from './words';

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
export class MqttDeviceDiscoveryService {
  /** Announcements are kept by the broker and come at once. Shorter in tests. */
  listenMs = 4_000;
  private readonly logger = new Logger(MqttDeviceDiscoveryService.name);

  constructor(
    private readonly devices: MqttDeviceService,
    private readonly client: MqttClientService,
    private readonly topics: MqttTopicsService,
    private readonly lookup: MqttDevicePictureLookupService,
    private readonly pictures: DevicePictureService,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
  ) {}

  async discover({ prefix = DEFAULT_PREFIX, language = 'en' }: DiscoverMqttDevicesDto): Promise<DiscoveredDevicesDto> {
    const servers = await this.servers.listServers();
    if (servers.length === 0) return { devices: [], servers: [], reason: 'no_mqtt_servers' };
    const added = (await this.devices.records()).filter(({ definition }) => definition.discoveryId !== null);
    // Every server listens at the same time; one that does not answer must not hold up or fail the others.
    const results = await Promise.all(servers.map((server) => this.search(server, prefix, language, added)));
    const devices = results
      .flatMap(({ devices: found }) => found)
      .sort((a, b) => a.name.localeCompare(b.name) || a.serverId - b.serverId);
    const listed = results.map(({ server }) => server);
    const [first] = listed;
    return {
      devices,
      servers: listed,
      reason: listed.every(({ problem }) => problem !== null) ? first.problem : null,
    };
  }

  /** What one server announces; its problem when it cannot be searched. */
  private async search(
    { id, name }: Pick<MqttServerRecord, 'id' | 'name'>,
    prefix: string,
    language: Language,
    added: readonly MqttDeviceRecord[],
  ): Promise<{ server: DiscoveredServerDto; devices: DiscoveredDeviceDto[] }> {
    const failed = (problem: string) => ({ server: { id, name, problem }, devices: [] });
    if (!(await this.connected(id))) return failed('broker_disconnected');
    try {
      const groups = grouped(await heardEntities(this.topics, id, prefix, this.listenMs));
      const recognised = recognisedPictures(groups);
      // Every search also tells the devices that were added from it before what they are.
      await this.lookup
        .remember(id, recognised, added)
        .catch((error) => this.logger.warn(`The pictures of added devices could not be remembered: ${error}`));
      const found = groups.map((group) => foundDevice(group, id, language, recognised.get(group) ?? null));
      const pictures = await this.pictures.views(
        found.map(({ picture }) => ({ provider: MQTT_DEVICE_PROVIDER, picture })),
      );
      const devices = found.map((device, index) => ({
        ...answered(device, { id, name }, added),
        picture: pictures[index],
      }));
      return { server: { id, name, problem: null }, devices };
    } catch {
      return failed('search_failed');
    }
  }

  /**
   * Whether the server could be connected to within the time a search listens. A server that does not answer would
   * otherwise hold up the answer for every server until the connection gives up.
   */
  private async connected(serverId: number): Promise<boolean> {
    const cancel = new AbortController();
    const connecting = this.client.connect(serverId, false).then(
      () => true,
      () => false,
    );
    const late = wait(this.listenMs, false, { signal: cancel.signal }).catch(() => false);
    try {
      return await Promise.race([connecting, late]);
    } finally {
      cancel.abort();
    }
  }
}

function answered(
  found: FoundDevice,
  { id: serverId, name: serverName }: Pick<MqttServerRecord, 'id' | 'name'>,
  added: readonly MqttDeviceRecord[],
): Omit<DiscoveredDeviceDto, 'picture'> {
  const { ids, name, definition, unsupported, availability } = found;
  const isSame = ({ definition: own }: MqttDeviceRecord) =>
    ids.includes(own.discoveryId ?? '') && own.serverId === serverId;
  return {
    // The same device may be announced on several servers; each is found once per server.
    discoveryId: `${serverId}:${ids[0]}`,
    serverId,
    serverName,
    name,
    definition,
    unsupported: unsupported.map(({ reason, ...entity }) => ({ ...entity, reason: UNSUPPORTED[reason] })),
    notes: availability === 'partly' || availability === 'unsupported' ? [NOTES[availability]] : [],
    alreadyAdded: added.filter(isSame).map((device) => ({ id: device.id, name: device.name })),
  };
}
