import { Auth, NotAnMcpTool, type AuthenticatedRequest, type PluginContext } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, Inject, Param, ParseIntPipe, Post, Put, Query, Req } from '@nestjs/common';
import { audit } from './audit';
import { BridgesService, type BridgeInput } from './bridge/bridges.service';
import type { BridgeConnection } from './bridge/connection';
import { BridgeDto, DiscoveryDto, SettingsDto } from './dto';
import { discover, type Discovery } from './features/discovery';
import type { FirmwareState } from './features/firmware';
import { FirmwareService } from './features/firmware.service';
import { closePairing, openPairing, pairingState, type PairingState } from './features/pairing';
import { asBadRequest, NO_DEVICE, notFound } from './refusals';
import { bridgeView, deviceInfo, type BridgeView, type DeviceInfo } from './views';

const PLUGIN_CONTEXT = Symbol.for('attraccess.plugin.context');
const MAX_SERVERS = 50;

const whole = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;

const bridgeInput = ({ name, mqttServerId, baseTopic }: BridgeDto): BridgeInput => ({
  mqttServerId,
  baseTopic,
  name: name ?? null,
});

// The Shelly plugin's pages use the routes marked "additive only", and either plugin may be the older one: their paths,
// fields and statuses stay, and only new ones are added. acceptance/shelly-contract.spec.ts holds them.
@NotAnMcpTool('Sets up devices of a Zigbee network; flows and device pages use them')
@Auth('resources.update')
@Controller('zigbee2mqtt')
export class Zigbee2MqttController {
  constructor(
    @Inject(PLUGIN_CONTEXT) private readonly context: PluginContext,
    @Inject(BridgesService) private readonly bridges: BridgesService,
    @Inject(FirmwareService) private readonly firmware: FirmwareService,
  ) {}

  private view(connection: BridgeConnection): BridgeView {
    return bridgeView(connection, this.bridges.serverName(connection.config.mqttServerId));
  }

  /** Additive only. */
  @Get('bridges')
  async list(): Promise<BridgeView[]> {
    await this.bridges.sync();
    return this.bridges.all().map((connection) => this.view(connection));
  }

  @Post('bridges')
  async create(@Body() body: BridgeDto, @Req() request: AuthenticatedRequest): Promise<BridgeView> {
    const connection = await this.bridges.create(bridgeInput(body));
    await audit(this.context, request, 'zigbee.connection_created', connection);
    return this.view(connection);
  }

  @Put('bridges/:id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: BridgeDto,
    @Req() request: AuthenticatedRequest,
  ): Promise<BridgeView> {
    const connection = await this.bridges.update(id, bridgeInput(body));
    await audit(this.context, request, 'zigbee.connection_updated', connection);
    return this.view(connection);
  }

  /** The devices leave Attraccess; the Zigbee network stays as it is. */
  @Delete('bridges/:id')
  async delete(@Param('id', ParseIntPipe) id: number, @Req() request: AuthenticatedRequest): Promise<void> {
    const connection = this.connection(id);
    await this.bridges.delete(id);
    await audit(this.context, request, 'zigbee.connection_deleted', connection);
  }

  @Post('discovery')
  async discovery(@Body() body: DiscoveryDto): Promise<Discovery> {
    const ids = (body.serverIds ?? []).filter(whole).slice(0, MAX_SERVERS);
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

  /** Additive only. */
  @Get('bridges/:id/pairing')
  pairing(@Param('id', ParseIntPipe) id: number, @Query('since') since?: string): PairingState {
    return pairingState(this.connection(id), Number(since) || undefined);
  }

  /** Additive only. */
  @Post('bridges/:id/pairing/start')
  async startPairing(
    @Param('id', ParseIntPipe) id: number,
    @Req() request: AuthenticatedRequest,
  ): Promise<{ since: number }> {
    const since = Date.now();
    const connection = this.connection(id);
    await openPairing(connection);
    await audit(this.context, request, 'zigbee.pairing_started', connection);
    return { since };
  }

  /** Additive only. */
  @Post('bridges/:id/pairing/stop')
  async stopPairing(@Param('id', ParseIntPipe) id: number): Promise<void> {
    await closePairing(this.connection(id));
  }

  private located(deviceId: string) {
    const located = this.bridges.locate(deviceId);
    if (!located?.device) throw notFound(NO_DEVICE);
    return located;
  }

  /** Additive only. */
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

  /** For a device that is broken or gone: only Zigbee2MQTT forgets it. Additive only. */
  @Post('devices/:deviceId/force-remove')
  async forceRemove(@Param('deviceId') deviceId: string, @Req() request: AuthenticatedRequest): Promise<void> {
    const { connection, device } = this.located(deviceId);
    await connection.request('device/remove', { id: deviceId, force: true }).catch(asBadRequest);
    await audit(this.context, request, 'zigbee.device_force_removed', connection, device);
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
  async installFirmware(@Param('deviceId') deviceId: string, @Req() request: AuthenticatedRequest): Promise<void> {
    const { connection, device } = await this.firmware.updates.install(deviceId);
    await audit(this.context, request, 'zigbee.firmware_update_started', connection, device);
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
  async saveSettings(@Body() body: SettingsDto): Promise<{ pictures: boolean }> {
    await this.bridges.setPictures(body.pictures);
    return { pictures: this.bridges.pictures };
  }
}
