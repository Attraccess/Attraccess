import { Auth, NotAnMcpTool, type PluginContext } from '@attraccess/plugins-backend-sdk';
import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Inject,
  NotFoundException,
  Param,
  ParseIntPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { BridgesService, type BridgeInput } from './bridge/bridges.service';
import type { BridgeConnection } from './bridge/connection';
import { discover, type Discovery } from './features/discovery';
import type { FirmwareState } from './features/firmware';
import { FirmwareService } from './features/firmware.service';
import { asBadRequest, closePairing, openPairing, pairingState, type PairingState } from './features/pairing';
import { bridgeView, deviceInfo, type BridgeView, type DeviceInfo } from './views';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const MAX_SERVERS = 50;

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

function bridgeInput(body: Partial<BridgeInput> | undefined): BridgeInput {
  if (!whole(body?.mqttServerId)) throw new BadRequestException('mqttServerId is required');
  if (typeof body.baseTopic !== 'string') throw new BadRequestException('baseTopic is required');
  return {
    mqttServerId: body.mqttServerId,
    baseTopic: body.baseTopic,
    name: typeof body.name === 'string' ? body.name : null,
  };
}

@NotAnMcpTool('Sets up devices of a Zigbee network; flows and device pages use them')
@Auth('resources.update')
@Controller('zigbee2mqtt')
export class Zigbee2MqttController {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(BridgesService) private readonly bridges: BridgesService,
    @Inject(FirmwareService) private readonly firmware: FirmwareService,
  ) {}

  @Get('bridges')
  async list(): Promise<BridgeView[]> {
    await this.bridges.sync();
    return this.bridges.all().map(bridgeView);
  }

  @Post('bridges')
  async create(@Body() body: Partial<BridgeInput>): Promise<BridgeView> {
    return bridgeView(await this.bridges.create(bridgeInput(body)));
  }

  @Put('bridges/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: Partial<BridgeInput>): Promise<BridgeView> {
    return bridgeView(await this.bridges.update(id, bridgeInput(body)));
  }

  /** The devices leave Attraccess; the Zigbee network stays as it is. */
  @Delete('bridges/:id')
  async delete(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await this.bridges.delete(id);
  }

  @Post('discovery')
  async discovery(@Body() body: { serverIds?: unknown }): Promise<Discovery> {
    const ids = Array.isArray(body?.serverIds) ? body.serverIds.filter(whole).slice(0, MAX_SERVERS) : [];
    const { discoveryConnectMs: connectMs, discoveryMs: waitMs } = this.bridges.timings;
    const found = await discover(this.context, ids, { connectMs, waitMs });
    const connected = new Set(this.bridges.all().map(({ config }) => `${config.mqttServerId} ${config.baseTopic}`));
    return {
      ...found,
      found: found.found.filter((bridge) => !connected.has(`${bridge.mqttServerId} ${bridge.baseTopic}`)),
    };
  }

  private connection(id: number): BridgeConnection {
    return this.bridges.require(id);
  }

  @Get('bridges/:id/pairing')
  pairing(@Param('id', ParseIntPipe) id: number, @Query('since') since?: string): PairingState {
    return pairingState(this.connection(id), Number(since) || 0);
  }

  @Post('bridges/:id/pairing/start')
  async startPairing(@Param('id', ParseIntPipe) id: number): Promise<{ since: number }> {
    const since = Date.now();
    await openPairing(this.connection(id));
    return { since };
  }

  @Post('bridges/:id/pairing/stop')
  async stopPairing(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await closePairing(this.connection(id));
  }

  private located(deviceId: string) {
    const located = this.bridges.locate(deviceId);
    if (!located?.device) throw new NotFoundException('Zigbee2MQTT does not have this device.');
    return located;
  }

  @Get('devices/:deviceId')
  device(@Param('deviceId') deviceId: string): DeviceInfo {
    const { connection, device } = this.located(deviceId);
    return deviceInfo(connection, device);
  }

  /** Interviews the device again and configures what it reports. */
  @Post('devices/:deviceId/setup')
  async setUp(@Param('deviceId') deviceId: string): Promise<void> {
    const { connection } = this.located(deviceId);
    await connection.request('device/interview', { id: deviceId }, 120_000).catch(asBadRequest);
    await connection.request('device/configure', { id: deviceId }, 120_000).catch((error: Error) => {
      // Many devices have nothing to configure.
      if (!error.message.includes('cannot be configured')) asBadRequest(error);
    });
  }

  /** For a device that is broken or gone: only Zigbee2MQTT forgets it. */
  @Post('devices/:deviceId/force-remove')
  async forceRemove(@Param('deviceId') deviceId: string): Promise<void> {
    const { connection } = this.located(deviceId);
    await connection.request('device/remove', { id: deviceId, force: true }).catch(asBadRequest);
  }

  @Get('devices/:deviceId/firmware')
  firmwareState(@Param('deviceId') deviceId: string): FirmwareState {
    return this.firmware.updates.state(deviceId);
  }

  @Post('devices/:deviceId/firmware/check')
  checkFirmware(@Param('deviceId') deviceId: string): Promise<{ available: boolean }> {
    return this.firmware.updates.check(deviceId);
  }

  @Post('devices/:deviceId/firmware/install')
  async installFirmware(@Param('deviceId') deviceId: string): Promise<void> {
    await this.firmware.updates.install(deviceId);
  }

  @Post('devices/:deviceId/firmware/abort')
  async abortFirmware(@Param('deviceId') deviceId: string): Promise<void> {
    await this.firmware.updates.abort(deviceId);
  }

  @Get('settings')
  async settings(): Promise<{ pictures: boolean }> {
    await this.bridges.sync();
    return { pictures: this.bridges.pictures };
  }

  @Put('settings')
  async saveSettings(@Body() body: { pictures?: unknown }): Promise<{ pictures: boolean }> {
    if (typeof body?.pictures !== 'boolean') throw new BadRequestException('pictures is required');
    await this.bridges.setPictures(body.pictures);
    return { pictures: this.bridges.pictures };
  }
}
