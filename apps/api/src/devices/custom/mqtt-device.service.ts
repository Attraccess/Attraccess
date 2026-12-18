// The MQTT devices administrators define: checked on the way in. They have no secrets.
import {
  MQTT_DEVICE_PROVIDER,
  MqttDeviceDefinitionSchema,
  type MqttDeviceDefinition,
  type MqttDeviceRecord,
  type MqttServerRecord,
} from '@attraccess/application-models';
import { ConflictException, Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { MqttServerUpdateChecks } from '../../mqtt/mqtt-server-update-checks';
import { MQTT_SERVER_STORE, type MqttServerStore } from '../../mqtt/mqtt-server-store.port';
import { CustomDeviceAuditService, type SavedDevice } from './custom-device-audit.service';
import {
  CustomDeviceServiceBase,
  parsedDefinition,
  placed,
  type PlaceOf,
  type SealedDefinition,
} from './custom-device-service.base';
import type { MqttDeviceDto } from './dto/mqtt-device.dto';
import type { DefinitionIssue } from './model/definition-issue';
import { checkMqttDefinition } from './model/mqtt-definition-check';
import { MQTT_DEVICE_STORE, type MqttDeviceStore } from './mqtt-device-store.port';

// inheritance: HTTP and MQTT devices share one lifecycle (saving, listing, auditing); the generic base keeps their data models apart, as the kinds differ only in their definition type.
@Injectable()
export class MqttDeviceService
  extends CustomDeviceServiceBase<MqttDeviceDefinition, MqttDeviceRecord, MqttDeviceDto>
  implements OnModuleInit
{
  constructor(
    @Inject(MQTT_DEVICE_STORE) private readonly devices: MqttDeviceStore,
    @Inject(MQTT_SERVER_STORE) private readonly servers: MqttServerStore,
    private readonly serverChecks: MqttServerUpdateChecks,
    audit: CustomDeviceAuditService,
  ) {
    super(MQTT_DEVICE_PROVIDER, devices, audit);
  }

  onModuleInit(): void {
    this.serverChecks.registerRemoval((server) => this.assertUnused(server));
  }

  async sealed(
    given: unknown,
    _before: MqttDeviceRecord | null,
    placeOf: PlaceOf = (path) => path,
    others: readonly DefinitionIssue[] = [],
  ): Promise<SealedDefinition<MqttDeviceDefinition>> {
    const definition = parsedDefinition(MqttDeviceDefinitionSchema, given, placeOf, others);
    const found = await this.servers.findExistingServerIds([definition.serverId]);
    const issues = [...others, ...placed(placeOf, checkMqttDefinition(definition, found))];
    return { definition, issues, missing: [], kept: new Set() };
  }

  protected answered({ id, name, definition, createdAt, updatedAt }: MqttDeviceRecord): MqttDeviceDto {
    return { id, name, definition, createdAt, updatedAt };
  }

  protected partsOf({ states, events, actions }: MqttDeviceDefinition): SavedDevice['parts'] {
    // The one server counts as the one connection.
    return { connections: 1, states: states.length, events: events.length, actions: actions.length };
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
