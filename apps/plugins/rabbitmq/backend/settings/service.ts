import type { PluginContext } from '@attraccess/plugins-backend-sdk';
import { Auth } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Get, HttpException, HttpStatus, Inject, Injectable, Param, Put } from '@nestjs/common';
import { ParseMqttServerIdPipe } from '../management/mqtt-server-id.pipe';
import { RabbitmqDetectionService } from '../detection/service';
import { requireMqttServerConfig } from '../management/config';
import { defaultManagementPort } from '../management/transport';
import { RABBITMQ_MANAGE_PERMISSION, RABBITMQ_VIEW_PERMISSION } from '../permissions';
import { tablesOf } from './storage';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');

// Mirrored on the frontend in frontend/src/settings/settings-api.ts.
export interface RabbitmqServerSettings {
  readonly mqttServerId: number;
  // The port the management API is probed and called on; null uses the default.
  readonly managementPort: number | null;
  // What null stands for: 15672, or 15671 when the MQTT server uses TLS.
  readonly defaultManagementPort: number;
}

// Body of PUT /rabbitmq/settings/:mqttServerId.
export interface UpdateRabbitmqServerSettingsDto {
  readonly managementPort?: number | null;
}

@Injectable()
export class RabbitmqSettingsService {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(RabbitmqDetectionService) private readonly detection: RabbitmqDetectionService,
  ) {}

  async get(mqttServerId: number): Promise<RabbitmqServerSettings> {
    const config = await requireMqttServerConfig(this.context, mqttServerId);
    return {
      mqttServerId,
      managementPort: config.managementPort ?? null,
      defaultManagementPort: defaultManagementPort(config.useTls),
    };
  }

  // Saves the management port and probes the broker again on the next detection.
  async update(mqttServerId: number, dto: UpdateRabbitmqServerSettingsDto): Promise<RabbitmqServerSettings> {
    const port = dto?.managementPort ?? null;
    if (port !== null && (!Number.isInteger(port) || port < 1 || port > 65535)) {
      throw new HttpException('The management port must be a whole number from 1 to 65535.', HttpStatus.BAD_REQUEST);
    }
    // Unknown servers answer 404 before anything is stored.
    await requireMqttServerConfig(this.context, mqttServerId);
    const { serverSettings } = tablesOf(this.context);
    if (port === null) {
      await serverSettings.delete({ mqttServerId });
    } else {
      await serverSettings.upsert({ mqttServerId, managementPort: port }, { conflictOn: ['mqttServerId'] });
    }
    this.detection.forget(mqttServerId);
    return this.get(mqttServerId);
  }
}

@Controller('rabbitmq')
export class RabbitmqSettingsController {
  // esbuild does not emit decorator metadata, so Nest cannot infer constructor
  // types for injection — always inject by an explicit token.
  constructor(@Inject(RabbitmqSettingsService) private readonly settings: RabbitmqSettingsService) {}

  @Auth(RABBITMQ_VIEW_PERMISSION)
  @Get('settings/:mqttServerId')
  get(@Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number): Promise<RabbitmqServerSettings> {
    return this.settings.get(mqttServerId);
  }

  @Auth(RABBITMQ_MANAGE_PERMISSION)
  @Put('settings/:mqttServerId')
  update(
    @Param('mqttServerId', ParseMqttServerIdPipe) mqttServerId: number,
    @Body() dto: UpdateRabbitmqServerSettingsDto,
  ): Promise<RabbitmqServerSettings> {
    return this.settings.update(mqttServerId, dto);
  }
}
