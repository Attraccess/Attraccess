// The MQTT devices administrators define: checked on the way in. They have no secrets.
import {
  MQTT_DEVICE_PROVIDER,
  MqttDeviceDefinitionSchema,
  type MqttDeviceDefinition,
  type MqttDevicePicture,
  type MqttServerRecord,
} from '@attraccess/application-models';
import { ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import type { AuditActor } from '../../audit/recorder/audit-event';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { CustomDeviceAuditService, type SavedDevice } from './custom-device-audit.service';
import {
  CustomDeviceLifecycle,
  parsedDefinition,
  placed,
  type PlaceOf,
  type SealedDefinition,
} from './custom-device-lifecycle';
import type { MqttDeviceDto } from './dto/mqtt-device.dto';
import type { DefinitionIssue } from './model/definition-issue';
import { checkMqttDefinition } from './model/mqtt-definition-check';
import { MQTT_DEVICE_STORE, type MqttDeviceRecord, type MqttDeviceStore } from './mqtt-device-store.port';

const NO_SUCH_FIELD = {
  message: 'An MQTT device has no such field.',
  messageDe: 'Ein MQTT-Gerät hat dieses Feld nicht.',
};

/** The device as the API answers it. */
const answeredMqtt = ({ id, name, definition, createdAt, updatedAt }: MqttDeviceRecord): MqttDeviceDto => ({
  id,
  name,
  definition,
  createdAt,
  updatedAt,
});

const mqttPartsOf = ({ states, events, actions }: MqttDeviceDefinition): SavedDevice['parts'] => ({
  // The one server counts as the one connection.
  connections: 1,
  states: states.length,
  events: events.length,
  actions: actions.length,
});

@Injectable()
export class MqttDeviceService implements OnModuleInit {
  private readonly lifecycle: CustomDeviceLifecycle<MqttDeviceDefinition, MqttDeviceDto>;

  constructor(
    @Inject(MQTT_DEVICE_STORE) private readonly devices: MqttDeviceStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly serverChecks: MqttServerUpdateChecks,
    audit: CustomDeviceAuditService,
  ) {
    this.lifecycle = new CustomDeviceLifecycle({
      key: MQTT_DEVICE_PROVIDER,
      store: devices,
      audit,
      answered: answeredMqtt,
      partsOf: mqttPartsOf,
      sealed: (given, before, placeOf, others) => this.sealed(given, before, placeOf, others),
    });
  }

  onModuleInit(): void {
    this.serverChecks.registerRemoval((server) => this.assertUnused(server));
  }

  /** Tells the ID of every device that was created, changed or deleted. */
  onChange(listener: (id: string) => void): () => void {
    return this.lifecycle.onChange(listener);
  }

  records(): Promise<MqttDeviceRecord[]> {
    return this.lifecycle.records();
  }

  record(id: string): Promise<MqttDeviceRecord | null> {
    return this.lifecycle.record(id);
  }

  list(): Promise<MqttDeviceDto[]> {
    return this.lifecycle.list();
  }

  get(id: string): Promise<MqttDeviceDto> {
    return this.lifecycle.get(id);
  }

  create(name: string, given: unknown, actor: AuditActor): Promise<MqttDeviceDto> {
    return this.lifecycle.create(name, given, actor);
  }

  update(id: string, name: string, given: unknown, actor: AuditActor): Promise<MqttDeviceDto> {
    return this.lifecycle.update(id, name, given, actor);
  }

  /** Only the name; the definition stays as it is. */
  rename(id: string, name: string, actor: AuditActor): Promise<void> {
    return this.lifecycle.rename(id, name, actor);
  }

  /** Through the device pages (`DELETE /devices/:provider/:deviceId`), which found the device under its own kind. */
  remove(id: string, actor: AuditActor): Promise<void> {
    return this.lifecycle.remove(id, actor);
  }

  /** What the discovery recognised a device by. Changes nothing else: its observations go on. */
  setPicture(id: string, picture: MqttDevicePicture): Promise<void> {
    return this.devices.setPicture(id, picture);
  }

  keptBeside(): Promise<ReadonlyMap<string, string>> {
    return this.devices.keptBeside();
  }

  /** Hides a hint for everyone, so the audit log says who did it. */
  async setKeptBeside(id: string, other: string, actor: AuditActor): Promise<void> {
    await this.lifecycle.noted(id, () => this.devices.setKeptBeside(id, other), actor);
  }

  /** A definition ready to be used and what is wrong with it. Throws when it is none. */
  async sealed(
    given: unknown,
    before: MqttDeviceRecord | null,
    placeOf: PlaceOf = (path) => path,
    others: readonly DefinitionIssue[] = [],
  ): Promise<SealedDefinition<MqttDeviceDefinition>> {
    const definition = parsedDefinition(MqttDeviceDefinitionSchema, given, placeOf, others, NO_SUCH_FIELD);
    const found = await this.servers.findExistingServerIds([definition.serverId]);
    const issues = [...others, ...placed(placeOf, checkMqttDefinition(definition, found))];
    // The form does not show it, and whoever leaves it out does not mean to take it away.
    definition.picture ??= before?.definition.picture;
    if (!definition.picture) delete definition.picture;
    return { definition, issues, missing: [], kept: new Set() };
  }

  private async assertUnused({ id, name }: MqttServerRecord): Promise<void> {
    const devices = await this.devices.findOnServer(id);
    if (devices.length === 0) return;
    throw new ConflictException({
      statusCode: 409,
      error: 'Conflict',
      code: 'MQTT_SERVER_USED_BY_DEVICES',
      message: `The server "${name}" cannot be deleted: ${devices.map((device) => `"${device.name}"`).join(', ')} uses it. Change or delete these devices first.`,
      devices,
    });
  }
}
