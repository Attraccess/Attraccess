import { Auth, type AuthenticatedRequest } from '@attraccess/plugins-backend-sdk';
import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, Req } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { auditActorOf } from '../../audit/recorder/audit-event';
import { INVALID, NOT_FOUND } from './controller-responses';
import { CustomDeviceService } from './custom-device.service';
import { CustomDeviceDto, SaveCustomDeviceDto } from './dto/custom-device.dto';
import { DiscoverCustomDevicesDto, DiscoveredDevicesDto } from './dto/discovery.dto';
import {
  CustomDeviceActionTestDto,
  CustomDeviceConnectionTestDto,
  CustomDeviceEventTestDto,
  CustomDeviceStateTestDto,
  TestCustomDeviceActionDto,
  TestCustomDeviceConnectionDto,
  TestCustomDeviceEventDto,
  TestCustomDeviceStateDto,
} from './dto/trial.dto';
import { CustomDeviceDiscoveryService } from './discovery/custom-device-discovery.service';
import { CustomDeviceTrialService } from './trial/custom-device-trial.service';

/** MQTT devices: one MQTT server, MQTT states, events, availability and actions. */
@ApiTags('Devices')
@Controller('devices/mqtt')
@Auth('resources.update')
export class MqttDeviceController {
  constructor(
    private readonly devices: CustomDeviceService,
    private readonly trials: CustomDeviceTrialService,
    private readonly discovery: CustomDeviceDiscoveryService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'All MQTT devices', operationId: 'mqttDevicesGetAll' })
  @ApiResponse({ status: 200, type: CustomDeviceDto, isArray: true })
  getAll(): Promise<CustomDeviceDto[]> {
    return this.devices.list('mqtt');
  }

  @Get(':id')
  @ApiOperation({ summary: 'One MQTT device', operationId: 'mqttDevicesGetOneById' })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(NOT_FOUND)
  getOneById(@Param('id', ParseUUIDPipe) id: string): Promise<CustomDeviceDto> {
    return this.devices.get('mqtt', id);
  }

  @Post()
  @ApiOperation({ summary: 'Define an MQTT device', operationId: 'mqttDevicesCreateOne' })
  @ApiResponse({ status: 201, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  createOne(@Body() body: SaveCustomDeviceDto, @Req() req: AuthenticatedRequest): Promise<CustomDeviceDto> {
    return this.devices.create('mqtt', body, auditActorOf(req.user));
  }

  @Put(':id')
  @ApiOperation({
    summary: 'Change an MQTT device',
    description: 'Takes effect at once, also for flows that are waiting for it.',
    operationId: 'mqttDevicesUpdateOne',
  })
  @ApiResponse({ status: 200, type: CustomDeviceDto })
  @ApiResponse(INVALID)
  @ApiResponse(NOT_FOUND)
  updateOne(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: SaveCustomDeviceDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceDto> {
    return this.devices.update('mqtt', id, body, auditActorOf(req.user));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Delete an MQTT device', operationId: 'mqttDevicesDeleteOne' })
  @ApiResponse({ status: 204, description: 'Deleted. Flows that use it keep their nodes.' })
  @ApiResponse(NOT_FOUND)
  deleteOne(@Param('id', ParseUUIDPipe) id: string, @Req() req: AuthenticatedRequest): Promise<void> {
    return this.devices.remove(id, auditActorOf(req.user), 'mqtt');
  }

  @Post('test/connection')
  @HttpCode(200)
  @ApiOperation({ summary: 'Try a connection of an MQTT device', operationId: 'mqttDevicesTestConnection' })
  @ApiResponse({ status: 200, type: CustomDeviceConnectionTestDto })
  @ApiResponse(INVALID)
  testConnection(@Body() body: TestCustomDeviceConnectionDto): Promise<CustomDeviceConnectionTestDto> {
    return this.trials.connection('mqtt', body);
  }

  @Post('test/state')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Read one state of an MQTT device now',
    description: 'It waits for the next message; one the broker keeps comes at once.',
    operationId: 'mqttDevicesTestState',
  })
  @ApiResponse({ status: 200, type: CustomDeviceStateTestDto })
  @ApiResponse(INVALID)
  testState(@Body() body: TestCustomDeviceStateDto): Promise<CustomDeviceStateTestDto> {
    return this.trials.state('mqtt', body);
  }

  @Post('test/action')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Run one action of an MQTT device',
    description: 'It really happens, once, and is written to the audit log.',
    operationId: 'mqttDevicesTestAction',
  })
  @ApiResponse({ status: 200, type: CustomDeviceActionTestDto })
  @ApiResponse(INVALID)
  testAction(
    @Body() body: TestCustomDeviceActionDto,
    @Req() req: AuthenticatedRequest,
  ): Promise<CustomDeviceActionTestDto> {
    return this.trials.action('mqtt', body, auditActorOf(req.user));
  }

  @Post('test/event')
  @HttpCode(200)
  @ApiOperation({ summary: 'Wait for one event of an MQTT device', operationId: 'mqttDevicesTestEvent' })
  @ApiResponse({ status: 200, type: CustomDeviceEventTestDto })
  @ApiResponse(INVALID)
  testEvent(@Body() body: TestCustomDeviceEventDto): Promise<CustomDeviceEventTestDto> {
    return this.trials.event('mqtt', body);
  }

  @Post('discover')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Find devices that announce themselves over MQTT for Home Assistant, on every MQTT server',
    description:
      'Listens for a few seconds on all servers at once. A server that is not connected is told in `servers` and does not stop the others. Nothing is added; each definition can be sent to `POST /devices/mqtt`.',
    operationId: 'mqttDevicesDiscover',
  })
  @ApiResponse({ status: 200, type: DiscoveredDevicesDto })
  discover(@Body() body: DiscoverCustomDevicesDto): Promise<DiscoveredDevicesDto> {
    return this.discovery.discover(body);
  }
}
